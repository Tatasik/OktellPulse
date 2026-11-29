"""Зависимости FastAPI: текущий пользователь по cookie-сессии и проверка ролей."""
import hashlib
from datetime import datetime, timezone

from fastapi import HTTPException, Request

from . import config, db


async def get_current_user(request: Request) -> dict | None:
    """Валидируем cookie: ищем hash токена среди активных сессий в БД."""
    token = request.cookies.get(config.COOKIE_NAME)
    if not token:
        return None
    token_hash = hashlib.sha256(token.encode()).digest()
    async with db.pool.acquire() as c:
        row = await c.fetchrow(
            "SELECT u.id, u.login, u.full_name, u.role, u.active, "
            "       s.expires_at, s.revoked_at "
            "FROM sessions s JOIN users u ON u.id = s.user_id "
            "WHERE s.token_hash = $1",
            token_hash,
        )
    if row is None or row["revoked_at"] is not None or not row["active"]:
        return None
    if row["expires_at"] < datetime.now(timezone.utc):
        return None
    return {"id": row["id"], "login": row["login"],
            "full_name": row["full_name"], "role": row["role"]}


async def require_user(request: Request) -> dict:
    user = await get_current_user(request)
    if user is None:
        raise HTTPException(status_code=401, detail="Требуется авторизация")
    return user


def require_roles(*roles: str):
    """Фабрика зависимостей: доступ только перечисленным ролям."""
    async def _dep(request: Request) -> dict:
        user = await require_user(request)
        if user["role"] not in roles:
            raise HTTPException(status_code=403, detail="Недостаточно прав")
        return user
    return _dep
