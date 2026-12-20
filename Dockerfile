# Imagem de produção do Fazenda Pixel (API FastAPI + frontend estático).
# Build:  docker build -t fazenda-pixel .
# Run:    docker run --rm -p 8000:8000 --env-file .env -v fpx_data:/data fazenda-pixel
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    APP_ENV=production \
    DB_PATH=/data/fazenda_pixel.db

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend ./backend
COPY frontend ./frontend

# O banco SQLite fica em um volume persistente (rode como usuário não-root).
RUN useradd --create-home --uid 10001 fpx \
    && mkdir -p /data \
    && chown -R fpx:fpx /data /app
USER fpx
VOLUME ["/data"]

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status == 200 else 1)"

# Um único worker: o lock de escrita e o rate limit em memória são por processo.
# Para escalar horizontalmente, use um banco compartilhado (ver docs/ARCHITECTURE.md).
CMD ["python", "-m", "uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--proxy-headers", "--forwarded-allow-ips", "*"]
