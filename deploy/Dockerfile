FROM python:3.12-slim AS backend

WORKDIR /app

COPY pyproject.toml README.md requirements.txt LICENSE ./
COPY backend ./backend
RUN pip install --no-cache-dir .

FROM node:22-alpine AS frontend

WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM python:3.12-slim

WORKDIR /app
COPY --from=backend /usr/local /usr/local
COPY config/hosted.yaml ./hosted.yaml
COPY --from=frontend /ui/dist ./frontend/dist
COPY LICENSE THIRD_PARTY.md scripts/image_notices.py ./
RUN python image_notices.py
LABEL org.opencontainers.image.licenses="Apache-2.0"
ENV PGSPLIT_DIST=/app/frontend/dist PYTHONDONTWRITEBYTECODE=1
RUN useradd --uid 10001 --create-home pgsplit && mkdir -p var/runtime && chown -R pgsplit:pgsplit var
USER pgsplit
VOLUME ["/app/var"]
HEALTHCHECK --interval=15s --timeout=5s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8091/health', timeout=3)"

EXPOSE 8091
CMD ["python", "-m", "pgsplit", "serve", "--config", "/app/hosted.yaml", "--host", "0.0.0.0", "--port", "8091"]
