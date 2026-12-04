"""Управление пользователями — только для администратора (этап 2)."""
import re

from asyncpg.exceptions import UniqueViolationError
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from .. import db
from ..deps import require_roles
from ..security import hash_password

router = APIRouter(prefix="/api/v1", tags=["users"])

ROLES = ("admin", "manager", "operator")
LOGIN_RE = re.compile(r"^[a-zA-Z0-9_.-]{3,32}$")


class UserIn(BaseModel):
    login: str
    full_name: str
    role: str
    password: str


class UserPatch(BaseModel):
    full_name: str | None = None
    role: str | None = None
    active: bool | None = None


class ResetPasswordIn(BaseModel):
    password: str


async def _active_admins_except(c, user_id: int) -> int:
    return await c.fetchval(
        "SELECT count(*) FROM users WHERE role = 'admin' AND active AND id <> $1",
        user_id,
    )


@router.get("/users")
async def list_users(admin_user: dict = Depends(require_roles("admin"))):
    async with db.pool.acquire() as c:
        rows = await c.fetch(
            "SELECT u.id, u.login, u.full_name, u.role, u.active, "
            "       u.created_at, u.last_login_at, u.employee_id, "
            "       e.full_name AS employee_name "
            "FROM users u LEFT JOIN employees e ON e.id = u.employee_id "
            "ORDER BY u.id"
        )
    return [dict(r) for r in rows]

@router.post("/users", status_code=201)
async def create_user(body: UserIn, request: Request,
                      admin_user: dict = Depends(require_roles("admin"))):
    login = body.login.strip()
    if not LOGIN_RE.fullmatch(login):
        raise HTTPException(status_code=400,
                            detail="Логин: 3–32 символа, латиница, цифры, . _ -")
    if body.role not in ROLES:
        raise HTTPException(status_code=400, detail=f"Роль должна быть одной из {ROLES}")
    if not body.full_name.strip():
        raise HTTPException(status_code=400, detail="Укажите ФИО сотрудника")
    if len(body.password) < 8:
        raise HTTPException(status_code=400, detail="Пароль должен быть не короче 8 символов")

    async with db.pool.acquire() as c:
        # Ищем или создаём сотрудника
        emp_id = await c.fetchval(
            "SELECT id FROM employees WHERE normalize_name($1) = normalized",
            body.full_name.strip()
        )
        if not emp_id:
            emp_id = await c.fetchval(
                "INSERT INTO employees(full_name, normalized) "
                "VALUES($1, normalize_name($1)) RETURNING id",
                body.full_name.strip()
            )
        else:
            # Проверяем, нет ли уже учётки у этого сотрудника
            existing = await c.fetchval(
                "SELECT id FROM users WHERE employee_id = $1", emp_id
            )
            if existing:
                raise HTTPException(status_code=409, 
                                    detail="У этого сотрудника уже есть учётная запись")
        
        if await c.fetchval("SELECT 1 FROM users WHERE lower(login) = lower($1)", login):
            raise HTTPException(status_code=409, detail="Логин уже занят")
        try:
            uid = await c.fetchval(
                "INSERT INTO users(login, full_name, password_hash, role, employee_id) "
                "VALUES($1, $2, $3, $4, $5) RETURNING id",
                login, body.full_name.strip(), hash_password(body.password), 
                body.role, emp_id
            )
        except UniqueViolationError:
            raise HTTPException(status_code=409,
                                detail="Логин уже занят или сотрудник уже имеет учётную запись")
        
        await db.audit(c, admin_user["id"], "user_create", "user", login,
                       f"Создан пользователь с ролью {body.role}",
                       request.client.host, request.headers.get("user-agent"))
    
    return {"id": uid, "login": login, "role": body.role, "employee_id": emp_id}

@router.patch("/users/{user_id}")
async def patch_user(user_id: int, body: UserPatch, request: Request,
                     admin_user: dict = Depends(require_roles("admin"))):
    if body.role is not None and body.role not in ROLES:
        raise HTTPException(status_code=400, detail=f"Роль должна быть одной из {ROLES}")

    async with db.pool.acquire() as c:
        row = await c.fetchrow(
            "SELECT id, login, full_name, role, active, employee_id FROM users WHERE id = $1", 
            user_id
        )
        if row is None:
            raise HTTPException(status_code=404, detail="Пользователь не найден")

        # Нельзя понизить или отключить последнего активного администратора
        losing_admin = (row["role"] == "admin" and row["active"]) and (
            (body.role is not None and body.role != "admin") or body.active is False
        )
        if losing_admin and await _active_admins_except(c, user_id) == 0:
            raise HTTPException(status_code=400,
                                detail="Нельзя понизить/отключить последнего активного администратора")

        changes: list[str] = []
        sets: list[str] = []
        args: list = []
        
        if body.full_name is not None and body.full_name.strip() != row["full_name"]:
            new_name = body.full_name.strip()
            # Триггер auto_link_employee заполняет employee_id только при NULL,
            # поэтому перенос привязки делаем явно: ищем сотрудника по ФИО.
            emp = await c.fetchval(
                "SELECT id FROM employees WHERE normalized = normalize_name($1)", new_name)
            if emp is not None:
                conflict = await c.fetchval(
                    "SELECT id FROM users WHERE employee_id = $1 AND id != $2",
                    emp, user_id)
                if conflict:
                    raise HTTPException(status_code=409,
                                        detail="У сотрудника с таким ФИО уже есть учётная запись")
                sets.append("employee_id = $" + str(len(args) + 1))
                args.append(emp)
            sets.append("full_name = $" + str(len(args) + 1))
            args.append(new_name)
            changes.append("ФИО")
        
        if body.role is not None and body.role != row["role"]:
            sets.append("role = $" + str(len(args) + 1))
            args.append(body.role)
            changes.append(f"роль → {body.role}")
        
        if body.active is not None and body.active != row["active"]:
            sets.append("active = $" + str(len(args) + 1))
            args.append(body.active)
            changes.append("активность")
        
        if not sets:
            return {"ok": True, "changed": []}
        
        args.append(user_id)
        await c.execute(f"UPDATE users SET {', '.join(sets)} WHERE id = $" + str(len(args)),
                        *args)
        
        # При отключении учётной записи завершаем её сессии
        if body.active is False:
            await c.execute(
                "UPDATE sessions SET revoked_at = now() "
                "WHERE user_id = $1 AND revoked_at IS NULL", user_id
            )
        
        await db.audit(c, admin_user["id"], "user_update", "user", row["login"],
                       "Изменено: " + ", ".join(changes),
                       request.client.host, request.headers.get("user-agent"))
    
    return {"ok": True, "changed": changes}

@router.post("/users/{user_id}/password")
async def reset_password(user_id: int, body: ResetPasswordIn, request: Request,
                         admin_user: dict = Depends(require_roles("admin"))):
    if len(body.password) < 8:
        raise HTTPException(status_code=400, detail="Пароль должен быть не короче 8 символов")
    async with db.pool.acquire() as c:
        row = await c.fetchrow("SELECT id, login FROM users WHERE id = $1", user_id)
        if row is None:
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        await c.execute("UPDATE users SET password_hash = $1 WHERE id = $2",
                        hash_password(body.password), user_id)
        await c.execute(
            "UPDATE sessions SET revoked_at = now() "
            "WHERE user_id = $1 AND revoked_at IS NULL", user_id)
        await db.audit(c, admin_user["id"], "pass_reset", "user", row["login"],
                       "Пароль сброшен администратором",
                       request.client.host, request.headers.get("user-agent"))
    return {"ok": True}


@router.delete("/users/{user_id}")
async def delete_user(user_id: int, request: Request,
                      admin_user: dict = Depends(require_roles("admin"))):
    if user_id == admin_user["id"]:
        raise HTTPException(status_code=400, detail="Нельзя удалить свою учётную запись")
    async with db.pool.acquire() as c:
        row = await c.fetchrow("SELECT id, login, role, active FROM users WHERE id = $1",
                               user_id)
        if row is None:
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        if row["role"] == "admin" and row["active"] \
                and await _active_admins_except(c, user_id) == 0:
            raise HTTPException(status_code=400,
                                detail="Нельзя удалить последнего активного администратора")
        await c.execute("DELETE FROM users WHERE id = $1", user_id)  # сессии удалятся CASCADE
        await db.audit(c, admin_user["id"], "user_delete", "user", row["login"],
                       "Учётная запись удалена",
                       request.client.host, request.headers.get("user-agent"))
    return {"ok": True}


@router.get("/audit")
async def audit_list(limit: int = 50, offset: int = 0,
                     admin_user: dict = Depends(require_roles("admin"))):
    limit = max(1, min(limit, 200))
    offset = max(0, offset)
    async with db.pool.acquire() as c:
        rows = await c.fetch(
            "SELECT a.id, a.ts, a.action, coalesce(u.login, '') AS actor, "
            "       a.target_type, a.target_id, a.detail, a.ip "
            "FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id "
            "ORDER BY a.id DESC LIMIT $1 OFFSET $2",
            limit, offset,
        )
    return [dict(r) for r in rows]
