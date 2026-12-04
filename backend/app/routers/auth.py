"""Авторизация: вход/выход, текущий пользователь, смена своего пароля.

Сессии: случайный 64-символьный токен в HttpOnly-cookie; в БД хранится только
sha256-хеш токена (утечка дампа БД не даёт действующих сессий).
"""
import hashlib
import secrets
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from .. import config, db
from ..deps import require_user
from ..security import hash_password, verify_password

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

# Защита от брутфорса: 5 неудач подряд по паре IP+логин → блокировка на 30 секунд
LOGIN_MAX_FAILS = 5
LOCK_SECONDS = 30
_locks: dict[str, list] = {}


class LoginIn(BaseModel):
    login: str
    password: str
    remember: bool = False


class ChangePasswordIn(BaseModel):
    old_password: str
    new_password: str


def _locked(key: str) -> bool:
    now = time.monotonic()
    # Подчищаем истекшие блокировки, чтобы словарь не рос бесконечно
    expired = [k for k, v in _locks.items() if v[1] <= now]
    for k in expired:
        _locks.pop(k, None)
    entry = _locks.get(key)
    return bool(entry and entry[1] > now)


def _register_fail(key: str) -> None:
    entry = _locks.get(key) or [0, 0.0]
    entry[0] += 1
    if entry[0] >= LOGIN_MAX_FAILS:
        entry[0] = 0
        entry[1] = time.monotonic() + LOCK_SECONDS
    _locks[key] = entry


@router.post("/login")
async def login(body: LoginIn, request: Request, response: Response):
    key = f"{request.client.host}:{body.login.strip().lower()}"
    if _locked(key):
        raise HTTPException(status_code=429,
                            detail="Слишком много попыток входа. Повторите через 30 секунд")

    async with db.pool.acquire() as c:
        row = await c.fetchrow(
            "SELECT u.id, u.login, u.full_name, u.role, u.active, u.password_hash, "
            "       u.employee_id, e.full_name AS employee_name "
            "FROM users u "
            "LEFT JOIN employees e ON e.id = u.employee_id "
            "WHERE lower(u.login) = lower($1)",
            body.login.strip(),
        )
        ok = bool(row and row["active"]
                  and verify_password(row["password_hash"], body.password))
        if not ok:
            _register_fail(key)
            await db.audit(c, row["id"] if row else None, "login_fail",
                           None, None, f"Неудачный вход: {body.login.strip()}",
                           request.client.host, request.headers.get("user-agent"))
            raise HTTPException(status_code=401, detail="Неверный логин или пароль")

        _locks.pop(key, None)
        token = secrets.token_hex(32)
        token_hash = hashlib.sha256(token.encode()).digest()
        if body.remember:
            ttl = timedelta(days=config.SESSION_TTL_REMEMBER_DAYS)
            detail = f"Сессия на {config.SESSION_TTL_REMEMBER_DAYS} дней"
        else:
            ttl = timedelta(hours=config.SESSION_TTL_HOURS)
            detail = f"Сессия на {config.SESSION_TTL_HOURS} часов"
        expires = datetime.now(timezone.utc) + ttl
        await c.execute(
            "INSERT INTO sessions(user_id, token_hash, expires_at, remember, ip, user_agent) "
            "VALUES($1, $2, $3, $4, $5, $6)",
            row["id"], token_hash, expires, body.remember,
            request.client.host, request.headers.get("user-agent"),
        )
        await c.execute("UPDATE users SET last_login_at = now() WHERE id = $1", row["id"])
        await db.audit(c, row["id"], "login_ok", None, None, detail,
                       request.client.host, request.headers.get("user-agent"))

    response.set_cookie(
        config.COOKIE_NAME, token,
        httponly=True, samesite="lax",  # Secure не ставим: контур HTTP без TLS
        max_age=int(ttl.total_seconds()), path="/",
    )
    return {"id": row["id"], "login": row["login"],
        "full_name": row["full_name"], "role": row["role"],
        "employee_id": row["employee_id"],
        "employee_name": row["employee_name"] or row["full_name"]}

@router.post("/logout")
async def logout(request: Request, response: Response):
    token = request.cookies.get(config.COOKIE_NAME)
    if token:
        token_hash = hashlib.sha256(token.encode()).digest()
        async with db.pool.acquire() as c:
            revoked = await c.fetchval(
                "UPDATE sessions SET revoked_at = now() "
                "WHERE token_hash = $1 AND revoked_at IS NULL RETURNING user_id",
                token_hash,
            )
            if revoked:
                await db.audit(c, revoked, "logout", None, None, "Выход из системы",
                               request.client.host, request.headers.get("user-agent"))
    response.delete_cookie(config.COOKIE_NAME, path="/")
    return {"ok": True}


@router.get("/me")
async def me(user: dict = Depends(require_user)):
    async with db.pool.acquire() as c:
        row = await c.fetchrow(
            "SELECT u.id, u.login, u.full_name, u.role, u.employee_id, "
            "       e.full_name AS employee_name "
            "FROM users u "
            "LEFT JOIN employees e ON e.id = u.employee_id "
            "WHERE u.id = $1",
            user["id"]
        )
    return {
        "id": row["id"],
        "login": row["login"],
        "full_name": row["full_name"],
        "role": row["role"],
        "employee_id": row["employee_id"],
        "employee_name": row["employee_name"] or row["full_name"]
    }

@router.post("/password")
async def change_password(body: ChangePasswordIn, request: Request,
                          user: dict = Depends(require_user)):
    if len(body.new_password) < 8:
        raise HTTPException(status_code=400,
                            detail="Новый пароль должен быть не короче 8 символов")
    token = request.cookies.get(config.COOKIE_NAME) or ""
    token_hash = hashlib.sha256(token.encode()).digest()
    async with db.pool.acquire() as c:
        stored = await c.fetchval("SELECT password_hash FROM users WHERE id = $1", user["id"])
        if not verify_password(stored, body.old_password):
            raise HTTPException(status_code=400, detail="Старый пароль неверен")
        await c.execute("UPDATE users SET password_hash = $1 WHERE id = $2",
                        hash_password(body.new_password), user["id"])
        # Все прочие сессии пользователя завершаем
        await c.execute(
            "UPDATE sessions SET revoked_at = now() "
            "WHERE user_id = $1 AND token_hash <> $2 AND revoked_at IS NULL",
            user["id"], token_hash,
        )
        await db.audit(c, user["id"], "pass_change", "user", user["login"],
                       "Пароль изменён пользователем", request.client.host,
                       request.headers.get("user-agent"))
    return {"ok": True}
