# Cockpit: Server (Node, TypeScript) und gebaute Oberfläche in einem Image.
# Gebaut wird auf dem Zielrechner (docker compose build), nicht für fremde Prozessor-Arten.
FROM node:24-bookworm-slim

# Texterkennung für Dokumente: Poppler (PDF-Text, Seiten als Bild) und Tesseract mit Deutsch;
# libheif-examples (heif-convert) wandelt iPhone-Fotos (HEIC) beim Teilen in JPEG
RUN apt-get update \
 && apt-get install -y --no-install-recommends poppler-utils tesseract-ocr tesseract-ocr-deu libheif-examples \
 && rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm@12.3.4

WORKDIR /app

# Zuerst nur die Paketlisten: so bleibt die Installation zwischengespeichert, solange sich nichts ändert
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm --filter @cockpit/web build

ENV NODE_ENV=production \
    COCKPIT_HOST=0.0.0.0 \
    COCKPIT_DATA_DIR=/data \
    COCKPIT_WEB_DIR=/app/apps/web/dist

# Daten (Datenbank, Wissen, Backups) liegen außerhalb des Images
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME /data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

WORKDIR /app/apps/server
CMD ["node_modules/.bin/tsx", "src/index.ts"]
