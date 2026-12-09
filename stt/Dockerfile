# Lokale Spracherkennung (NVIDIA Parakeet TDT 0.6B v3 über ONNX, Deutsch u. a.).
# Läuft auf der CPU: auf dem Server rund zehnmal schneller als Echtzeit, die Grafikkarte bleibt frei.
# Audio wird nur im Arbeitsspeicher verarbeitet, nie gespeichert.
FROM python:3.12-slim

ENV PIP_NO_CACHE_DIR=1 \
    HF_HOME=/models

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY app.py words.py ./

EXPOSE 8000
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
