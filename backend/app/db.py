"""Пул соединений asyncpg, инициализация схемы и первого администратора."""
import asyncpg
from pathlib import Path

from . import config
from .security import hash_password

pool: asyncpg.Pool | None = None


async def init() -> None:
    global pool
    pool = await asyncpg.create_pool(config.PG_DSN, min_size=1, max_size=5)
    await _init_schema()
    await _apply_migrations()
    await _ensure_first_admin()


async def close() -> None:
    if pool is not None:
        await pool.close()


async def ping() -> bool:
    try:
        async with pool.acquire() as c:
            return (await c.fetchval("SELECT 1")) == 1
    except Exception:
        return False


async def _init_schema() -> None:
    """Базовая схема применяется один раз: ориентируемся на наличие таблицы users."""
    async with pool.acquire() as c:
        if await c.fetchval("SELECT to_regclass('public.users')") is not None:
            return
        sql = (Path(__file__).parent / "schema.sql").read_text(encoding="utf-8")
        await c.execute(sql)


async def _apply_migrations() -> None:
    """Идемпотентные миграции schema_v*.sql — применяются при каждом старте."""
    here = Path(__file__).parent
    for path in sorted(here.glob("schema_v*.sql")):
        sql = path.read_text(encoding="utf-8")
        async with pool.acquire() as c:
            await c.execute(sql)


async def _ensure_first_admin() -> None:
    """Первый администратор создаётся, если users пуста и задан пароль из env."""
    async with pool.acquire() as c:
        if await c.fetchval("SELECT count(*) FROM users") > 0:
            return
        if not config.FIRST_ADMIN_PASSWORD:
            print("ВНИМАНИЕ: FIRST_ADMIN_PASSWORD не задан — учётная запись admin не создана")
            return
        uid = await c.fetchval(
            "INSERT INTO users(login, full_name, password_hash, role) "
            "VALUES('admin', 'Администратор', $1, 'admin') RETURNING id",
            hash_password(config.FIRST_ADMIN_PASSWORD),
        )
        await audit(c, uid, "user_create", "user", "admin",
                    "Первый администратор создан при инициализации БД")


async def audit(c, actor_id, action, target_type=None, target_id=None,
                detail=None, ip=None, ua=None) -> None:
    """Единая точка записи в append-only журнал аудита."""
    await c.execute(
        "INSERT INTO audit_log(actor_id, action, target_type, target_id, detail, ip, user_agent) "
        "VALUES($1, $2, $3, $4, $5, $6, $7)",
        actor_id, action, target_type,
        str(target_id) if target_id is not None else None,
        detail, ip, ua,
    )
