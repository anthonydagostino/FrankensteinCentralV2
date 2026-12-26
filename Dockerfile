# Stage 1: build the SPA
FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci
COPY frontend/ ./
# the build bakes the product version into the bundle (vite.config.ts reads ../VERSION)
COPY VERSION /VERSION
RUN npm run build

# Stage 2: python runtime
FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN useradd --create-home --uid 1000 frank
WORKDIR /app
# The locked versions, the ones CI tests, in a venv outside /app. Only a dependency change rebuilds this layer.
# uv does not write bytecode unless asked, and without it every start would compile the packages again.
RUN pip install --no-cache-dir uv==0.11.32
ENV UV_PROJECT_ENVIRONMENT=/opt/venv UV_PYTHON_DOWNLOADS=never UV_COMPILE_BYTECODE=1 UV_NO_CACHE=1 PATH="/opt/venv/bin:$PATH"
COPY backend/pyproject.toml backend/uv.lock /app/backend/
RUN cd /app/backend && uv sync --frozen --no-dev --no-install-project
COPY backend/app /app/backend/app
COPY backend/run.py /app/backend/run.py
COPY config /app/config
COPY VERSION /app/VERSION
COPY --from=frontend /build/dist /app/static
# compiled here, because the app may not write bytecode at run time
RUN python -m compileall -q /app/backend/app && mkdir -p /app/data && chown -R frank:frank /app
USER frank
WORKDIR /app/backend
EXPOSE 8000
HEALTHCHECK --interval=60s --timeout=5s --start-period=20s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health')"]
CMD ["python", "run.py"]
