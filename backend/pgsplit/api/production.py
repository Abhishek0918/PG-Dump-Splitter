"""Single-process admission and diagnostics for the private deployment."""
import logging
import os
import re
import shutil
import sqlite3
import time
from collections import OrderedDict
from tempfile import TemporaryFile
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import Request
from fastapi.responses import JSONResponse

from pgsplit.api.auth import COOKIE, _session_id

log = logging.getLogger("uvicorn.error")


def production_origin(cfg):
    if os.getenv("PGSPLIT_MODE", "local") == "local":
        return None
    origin = os.getenv("PGSPLIT_ORIGIN", "")
    if (os.getenv("PGSPLIT_MODE") != "production"
            or not re.fullmatch(r"https://[a-z0-9.-]+(:[0-9]{1,5})?", origin)
            or cfg.allow_path_jobs or not 0 < cfg.max_upload_bytes <= 25 * 1024**2
            or not 0 < cfg.extras.get("retention_hours", 0) <= 24
            or not os.getenv("PGSPLIT_DIST")):
        raise RuntimeError("Production requires HTTPS origin, UI assets, upload-only limits and retention")
    cfg.extras["production"] = True
    return origin


def install_controls(app, service, origin):
    host = urlsplit(origin).netloc
    windows = OrderedDict()
    counters = {"requests": 0, "errors": 0, "throttled": 0}

    def allowed(key, limit):
        now = time.monotonic()
        start, count = windows.pop(key, (now, 0))
        if now - start >= 60:
            start, count = now, 0
        windows[key] = (start, count + 1)
        if len(windows) > 4096:
            windows.popitem(last=False)
        return count < limit

    def reject(status, message):
        return JSONResponse({"detail": message}, status_code=status)

    async def dispatch(request, call_next):
        path = request.url.path.rstrip("/")
        if path == "/ready" and request.headers.get("x-pgsplit-client"):
            return reject(404, "Unavailable")
        if path in ("/health", "/ready"):
            return await call_next(request)
        if request.headers.get("host") != host or request.headers.get("x-forwarded-proto") != "https":
            return reject(400, "Invalid proxy or host")
        if path in ("/docs", "/redoc", "/openapi.json", "/api/auth/register"):
            return reject(404, "Unavailable")
        if request.method not in ("GET", "HEAD"):
            if request.headers.get("origin") != origin:
                return reject(403, "Invalid request origin")
            size = request.headers.get("content-length", "" if path == "/api/jobs/upload" else "0")
            limit = service.config.max_upload_bytes + 65536 if path == "/api/jobs/upload" else 16384
            if not size.isdecimal() or len(size) > 10 or int(size) > limit:
                return reject(413, "Invalid or excessive request size")
            peer = request.headers.get("x-pgsplit-client", "unknown")
            if not allowed((peer, path == "/api/auth/login"), 10 if path == "/api/auth/login" else 60):
                counters["throttled"] += 1
                return JSONResponse({"detail": "Try again in a minute"}, 429, headers={"Retry-After": "60"})
            if path == "/api/jobs/upload":
                token = request.cookies.get(COOKIE)
                if not token or not service.store.get_user_for_session(_session_id(token)):
                    return reject(401, "Sign in before uploading")
        return await call_next(request)

    @app.middleware("http")
    async def protect(request: Request, call_next):
        rid = uuid4().hex
        started = time.monotonic()
        counters["requests"] += 1
        try:
            response = await dispatch(request, call_next)
        except Exception as exc:
            log.error("request_id=%s error=%s", rid, type(exc).__name__)
            response = reject(500, "Request failed")
        if response.status_code >= 500:
            counters["errors"] += 1
        if request.url.path not in ("/health", "/ready"):
            log.info("request_id=%s method=%s status=%d duration_ms=%d", rid, request.method,
                     response.status_code, (time.monotonic()-started)*1000)
        response.headers.update({
            "X-Request-ID": rid, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
            "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
        })
        return response

    @app.get("/ready")
    def ready():
        root = service.config.runtime_dir
        try:
            free = shutil.disk_usage(root).free
            with TemporaryFile(dir=root):
                pass
            with service.store._connect() as db:
                db.execute("SELECT job_id FROM jobs LIMIT 1")
            if free < service.config.max_upload_bytes * 8:
                return reject(503, "Low disk space")
        except (OSError, sqlite3.Error):
            return reject(503, "Storage unavailable")
        return {"status": "ready", "free_bytes": free, "in_flight": len(service.runner.active), **counters}
