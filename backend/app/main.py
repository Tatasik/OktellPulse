"""Oktell Pulse — точка входа FastAPI.

Этап 2 (авторизация) + этап 3 (данные, импорт) + этап 5 (детектор на сервере).
Документация API отключена (внутренний контур).
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from . import db
from . import phone_crypto
from .routers import auth, users, employees, reports, data, detector, export

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Fail-closed (8.7): без валидного PHONE_ENC_KEY приложение не стартует —
    # номера не должны тихо писаться открытым текстом.
    phone_crypto.ensure_ready()
    await db.init()
    yield
    await db.close()

app = FastAPI(title="Oktell Pulse API", lifespan=lifespan,
              docs_url=None, redoc_url=None, openapi_url=None)

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy":
        "default-src 'self'; "
        "style-src 'self' 'unsafe-inline'; "
        "font-src 'self'; "
        "script-src 'self'; "
        "img-src 'self' data:; "
        "connect-src 'self'",
}

@app.middleware("http")
async def headers_and_csrf(request: Request, call_next):
    if request.method in ("POST", "PUT", "PATCH", "DELETE") \
            and request.url.path.startswith("/api/"):
        if request.headers.get("x-requested-with") != "XMLHttpRequest":
            return JSONResponse({"detail": "CSRF check failed"}, status_code=403)
    response = await call_next(request)
    for key, value in SECURITY_HEADERS.items():
        response.headers.setdefault(key, value)
    return response

@app.get("/healthz")
async def healthz():
    ok = await db.ping()
    return JSONResponse({"status": "ok" if ok else "db_error"},
                        status_code=200 if ok else 503)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(employees.router)
app.include_router(reports.router)
app.include_router(data.router)
app.include_router(detector.router)
app.include_router(export.router)
app.mount("/", StaticFiles(directory="static", html=True), name="static")
