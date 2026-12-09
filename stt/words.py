"""Unsicher erkannte Wörter aus den Token-Sicherheiten der Spracherkennung (ohne Abhängigkeiten, testbar).

onnx-asr liefert mit `model.with_timestamps()` je Token (Wortteil) einen Log-Wahrscheinlichkeitswert. Ein neues
Wort beginnt mit einem Leerzeichen bzw. dem SentencePiece-Zeichen „▁“. Die Sicherheit eines Wortes ist die seines
unsichersten Teils: Ist ein Teil unsicher, ist es das ganze Wort.
"""

import math
import re

# Unter dieser Sicherheit (0 bis 1) gilt ein Wort als unsicher
THRESHOLD = 0.5
MAX_WORDS = 8
MAX_WORD_LENGTH = 40

_PUNCT = re.compile(r"^[\W_]+|[\W_]+$")


def words_with_confidence(tokens: list[str], logprobs: list[float]) -> list[tuple[str, float]]:
    """Tokens zu Wörtern zusammenfassen; Sicherheit = exp(kleinster Log-Wert der Teile)."""
    out: list[tuple[str, float]] = []
    word = ""
    worst = 0.0
    for token, lp in zip(tokens, logprobs):
        starts = token.startswith((" ", "▁"))
        piece = token.replace("▁", " ")
        if starts and word.strip():
            out.append((word.strip(), math.exp(worst)))
            word, worst = "", 0.0
        word += piece
        worst = min(worst, float(lp))
    if word.strip():
        out.append((word.strip(), math.exp(worst)))
    return out


def uncertain_words(
    tokens: list[str] | None, logprobs: list[float] | None, threshold: float = THRESHOLD
) -> list[str]:
    """Wörter unter der Schwelle, ohne Satzzeichen, ohne Doppelte, höchstens 8."""
    if not tokens or not logprobs or len(tokens) != len(logprobs):
        return []
    seen: list[str] = []
    for word, confidence in words_with_confidence(tokens, logprobs):
        clean = _PUNCT.sub("", word)[:MAX_WORD_LENGTH]
        if clean and confidence < threshold and clean not in seen:
            seen.append(clean)
    return seen[:MAX_WORDS]
