# Stage 1: Build React/Vite storefront bundle into /app/dist
FROM node:22-alpine AS frontend-builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --legacy-peer-deps; else npm install --legacy-peer-deps; fi

COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build

# Stage 2: Python Flask + Gunicorn production runtime serving API + /app/dist
FROM python:3.11-slim AS runtime
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    FLASK_CONFIG=config.ProductionConfig \
    PORT=8000

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    && rm -rf /var/lib/apt/lists/*

COPY flask_backend/requirements.txt ./flask_backend/requirements.txt
RUN pip install --no-cache-dir -r flask_backend/requirements.txt

COPY flask_backend ./flask_backend
COPY --from=frontend-builder /app/dist ./dist

RUN mkdir -p /app/flask_backend/instance

EXPOSE 8000

CMD ["sh", "-c", "gunicorn --chdir flask_backend --bind 0.0.0.0:${PORT:-8000} --workers 2 --threads 4 --timeout 60 wsgi:app"]
