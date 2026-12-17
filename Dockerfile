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

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY server/ ./server/
COPY uploads/seed/ ./uploads/seed/
COPY web/manifest.json ./web/manifest.json
COPY web/assets/ ./web/assets/
COPY --from=frontend-builder /app/client/dist ./client/dist

RUN mkdir -p /app/data /app/uploads/avatars /app/uploads/posts /app/uploads/stories /app/uploads/chat \
    && adduser --disabled-password --gecos "" quki \
    && chown -R quki:quki /app

USER quki

EXPOSE 8000

CMD ["sh", "-c", "uvicorn server.main:app --host 0.0.0.0 --port ${PORT:-8000} --ws-max-size 262144 --proxy-headers --forwarded-allow-ips='*'"]
