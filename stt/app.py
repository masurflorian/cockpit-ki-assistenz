"""Spracherkennung für Cockpit: nimmt Audio (webm, mp4, wav …), liefert Text. Nichts wird gespeichert oder geloggt."""

import logging
import os
import subprocess
import time

import numpy as np
import onnx_asr
from fastapi import FastAPI, File, HTTPException, UploadFile

from words import uncertain_words

MODEL_NAME = os.environ.get("STT_MODEL", "nemo-parakeet-tdt-0.6b-v3")
MAX_BYTES = 12 * 1024 * 1024
MAX_SECONDS = 600  # weitergeleitete Sprachnachrichten bis 10 Minuten
CHUNK_SECONDS = 25  # das Modell verarbeitet etwa 20 bis 30 s am Stück
SAMPLE_RATE = 16_000

log = logging.getLogger("stt")
logging.basicConfig(level=logging.INFO)

app = FastAPI()
model = None


# Das Modell liegt als echte Dateien in einem eigenen Ordner (nicht als Verknüpfungen im Download-Cache):
# die ONNX-Laufzeit lehnt Dateien ab, deren Pfad aus dem Modellordner herauszeigt.
MODEL_REPO = os.environ.get("STT_MODEL_REPO", "istupakov/parakeet-tdt-0.6b-v3-onnx")
MODEL_DIR = os.environ.get("STT_MODEL_DIR", "/models/parakeet-tdt-0.6b-v3")


@app.on_event("startup")
def load() -> None:
    global model
    t = time.time()
    if not os.path.exists(os.path.join(MODEL_DIR, "config.json")):
        from huggingface_hub import snapshot_download

        log.info("Lade Modell %s nach %s (einmalig, rund 2,5 GB) …", MODEL_REPO, MODEL_DIR)
        snapshot_download(MODEL_REPO, local_dir=MODEL_DIR)
    providers = ["CPUExecutionProvider"]
    # Mit Zeitstempeln: dann liefert onnx-asr je Token auch die Sicherheit (Log-Wahrscheinlichkeit)
    model = onnx_asr.load_model(MODEL_NAME, path=MODEL_DIR, providers=providers).with_timestamps()
    log.info("Modell %s geladen in %.1f s (%s)", MODEL_NAME, time.time() - t, providers)


@app.get("/health")
def health() -> dict:
    if model is None:
        raise HTTPException(503, "Modell wird noch geladen")
    return {"status": "ok", "model": MODEL_NAME}


def to_pcm(data: bytes) -> np.ndarray:
    """Beliebiges Audioformat → Mono, 16 kHz, Gleitkomma (ffmpeg, nur über Pipes)."""
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", "pipe:0", "-f", "f32le", "-ac", "1", "-ar", str(SAMPLE_RATE), "pipe:1"],
        input=data,
        capture_output=True,
        timeout=60,
    )
    if proc.returncode != 0 or not proc.stdout:
        raise HTTPException(422, "Die Aufnahme lässt sich nicht lesen")
    return np.frombuffer(proc.stdout, dtype=np.float32)


def chunks(pcm: np.ndarray) -> list[np.ndarray]:
    """Lange Aufnahmen an der leisesten Stelle kurz vor 25 s teilen, damit keine Wörter zerschnitten werden."""
    max_len = CHUNK_SECONDS * SAMPLE_RATE
    window = int(0.3 * SAMPLE_RATE)
    out: list[np.ndarray] = []
    rest = pcm
    while len(rest) > max_len:
        lo = int(max_len * 0.6)
        energies = [
            float(np.mean(np.abs(rest[i : i + window]))) for i in range(lo, max_len - window, window // 2)
        ]
        cut = lo + int(np.argmin(energies)) * (window // 2) + window // 2
        out.append(rest[:cut])
        rest = rest[cut:]
    out.append(rest)
    return out


@app.post("/transcribe")
async def transcribe(audio: UploadFile = File(...)) -> dict:
    data = await audio.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "Die Aufnahme ist zu groß")
    pcm = to_pcm(data)
    seconds = len(pcm) / SAMPLE_RATE
    if seconds < 0.4:
        raise HTTPException(422, "Die Aufnahme ist zu kurz")
    if seconds > MAX_SECONDS:
        raise HTTPException(413, "Die Aufnahme ist zu lang")
    t = time.time()
    parts: list[str] = []
    uncertain: list[str] = []
    for c in chunks(pcm):
        result = model.recognize(c, sample_rate=SAMPLE_RATE)
        parts.append(str(result.text).strip())
        for w in uncertain_words(result.tokens, result.logprobs):
            if w not in uncertain:
                uncertain.append(w)
    text = " ".join(p for p in parts if p)
    compute = time.time() - t
    # Nur Dauer und Zeit loggen, nie den Inhalt
    log.info("erkannt: %.1f s Audio in %.2f s, %d unsicher", seconds, compute, len(uncertain))
    return {
        "text": text,
        "uncertain": uncertain[:8],
        "audioSeconds": round(seconds, 2),
        "computeSeconds": round(compute, 2),
    }
