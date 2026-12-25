"""Entry point used by the Docker image and for local development."""

import os

import uvicorn

if __name__ == "__main__":
    port = int(os.environ.get("APP_PORT", "8000"))
    # an open live picture never ends by itself, so a restart waits five seconds for it and no longer
    uvicorn.run("app.main:app", host="0.0.0.0", port=port, log_level="info", timeout_graceful_shutdown=5)
