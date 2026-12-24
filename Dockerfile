# ---- Stage 1: Build React + TypeScript + Tailwind frontend ----
FROM node:22-alpine AS frontend-builder
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# ---- Stage 2: Python 3.12 FastAPI + WebSocket runtime ----
FROM python:3.12-slim
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8000

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY server/ ./server/
COPY uploads/seed/ ./uploads/seed/
COPY --from=frontend-builder /app/client/dist ./client/dist

RUN mkdir -p /app/data /app/uploads/avatars /app/uploads/posts /app/uploads/stories /app/uploads/chat /app/client/public/assets \
    && adduser --disabled-password --gecos "" quki \
    && chown -R quki:quki /app/data /app/uploads /app/client/public

USER quki

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/healthz', timeout=3)" || exit 1

CMD ["sh", "-c", "exec uvicorn server.main:app --workers 1 --host 0.0.0.0 --port ${PORT:-8000} --ws-max-size 524288 --proxy-headers --forwarded-allow-ips '*' --timeout-graceful-shutdown 10"]
