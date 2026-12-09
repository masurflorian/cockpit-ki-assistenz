"""App-Icons „Nachtglas“ ohne Zusatzpakete zeichnen (nur Standardbibliothek).

Motiv wie der Avatar der Chat-Leiste: dunkler Grund (--bg) mit warmem Lichtfleck oben rechts (--bg-glow),
darin ein Ocker-Kreis (--accent) mit dem Anfangsbuchstaben der Assistentin in --on-accent. Der Buchstabe ist
aus Rechtecken nach Manrope 800 nachgebaut (gerade Formen; nur F, E, L, T, H, I sind vorgesehen).

Aufruf (aus apps/web):  python3 -I scripts/icons.py [Buchstabe]
Bei einem neuen Namen der Assistentin neu erzeugen (CLAUDE.md).
"""

import math
import struct
import sys
import zlib
from pathlib import Path

BG = (0x10, 0x12, 0x16)
GLOW = (0x3A, 0x2C, 0x14)
ACCENT = (0xF0, 0xB8, 0x60)
ON_ACCENT = (0x1A, 0x14, 0x08)

# Balken des Buchstabens in Einheiten der Kreisgröße (x, y, Breite, Höhe; Ursprung oben links im Kreis)
STEM = 0.1
GLYPHS = {
    "F": [(0.39, 0.29, STEM, 0.42), (0.39, 0.29, 0.26, STEM), (0.39, 0.455, 0.215, 0.09)],
    "E": [(0.35, 0.27, STEM, 0.46), (0.35, 0.27, 0.31, STEM), (0.35, 0.445, 0.27, 0.11), (0.35, 0.60, 0.31, STEM)],
    "L": [(0.38, 0.27, STEM, 0.46), (0.38, 0.60, 0.29, STEM)],
    "T": [(0.31, 0.27, 0.38, STEM), (0.435, 0.27, STEM, 0.46)],
    "H": [(0.32, 0.27, STEM, 0.46), (0.55, 0.27, STEM, 0.46), (0.32, 0.445, 0.36, 0.11)],
    "I": [(0.435, 0.27, STEM, 0.46)],
}

SS = 3  # Überabtastung je Achse (Kantenglättung)


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw(size: int, circle: float, letter: str) -> bytes:
    """Ein quadratisches Icon; `circle` = Durchmesser des Kreises relativ zur Kantenlänge."""
    bars = GLYPHS[letter]
    d = size * circle
    left = (size - d) / 2
    top = (size - d) / 2
    cx = cy = size / 2
    r = d / 2
    # Lichtfleck: weicher Kreis oben rechts (wie .glow, blur 90 auf 390 px Breite)
    gx, gy, gr = size * 0.95, size * 0.02, size * 0.75
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            acc = [0, 0, 0]
            for sy in range(SS):
                for sx in range(SS):
                    px = x + (sx + 0.5) / SS
                    py = y + (sy + 0.5) / SS
                    gd = math.hypot(px - gx, py - gy) / gr
                    col = mix(BG, GLOW, max(0.0, 1 - gd) ** 1.6)
                    if math.hypot(px - cx, py - cy) <= r:
                        col = ACCENT
                        ux = (px - left) / d
                        uy = (py - top) / d
                        if any(bx <= ux < bx + bw and by <= uy < by + bh for bx, by, bw, bh in bars):
                            col = ON_ACCENT
                    acc[0] += col[0]
                    acc[1] += col[1]
                    acc[2] += col[2]
            n = SS * SS
            row += bytes((acc[0] // n, acc[1] // n, acc[2] // n))
        rows.append(bytes(row))
    return png(size, size, b"".join(rows))


def png(w: int, h: int, raw: bytes) -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    head = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def main() -> None:
    letter = (sys.argv[1] if len(sys.argv) > 1 else "F").upper()
    if letter not in GLYPHS:
        sys.exit(f"Buchstabe {letter} ist nicht vorgesehen: {', '.join(GLYPHS)}")
    out = Path(__file__).resolve().parent.parent / "public"
    # iOS rundet die Ecken selbst; der Kreis bleibt gut im Bild. Maskierbar: Kreis in der sicheren Zone (80 %).
    for name, size, circle in [
        ("icon-512.png", 512, 0.66),
        ("icon-192.png", 192, 0.66),
        ("apple-touch-icon.png", 180, 0.66),
        ("icon-maskable-512.png", 512, 0.52),
    ]:
        (out / name).write_bytes(draw(size, circle, letter))
        print("geschrieben:", name)


if __name__ == "__main__":
    main()
