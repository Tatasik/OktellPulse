"""Синхронизация справочника сотрудников из CSV-отчётов."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import db
from ..deps import require_roles

router = APIRouter(prefix="/api/v1/employees", tags=["employees"])

class EmployeeSyncIn(BaseModel):
    names: list[str]

@router.post("/sync")
async def sync_employees(body: EmployeeSyncIn,
                         admin_user: dict = Depends(require_roles("admin", "manager"))):
    """Upsert сотрудников по ФИО. Возвращает список новых."""
    if not body.names:
        return {"created": [], "total": 0}
    
    async with db.pool.acquire() as c:
        created = []
        for name in body.names:
            name = name.strip()
            if not name:
                continue
            # Проверяем существование
            exists = await c.fetchval(
                "SELECT id FROM employees WHERE normalize_name($1) = normalized",
                name
            )
            if not exists:
                # Создаём
                eid = await c.fetchval(
                    "INSERT INTO employees(full_name, normalized) "
                    "VALUES($1, normalize_name($1)) RETURNING id",
                    name
                )
                created.append({"id": eid, "name": name})
                
                # Автопривязываем существующую учётку, если есть
                await c.execute(
                    "UPDATE users SET employee_id = $1 "
                    "WHERE employee_id IS NULL AND normalize_name(full_name) = normalize_name($2)",
                    eid, name
                )

                # Руководители иногда принимают звонки, но дисциплинарные взыскания
                # к ним не применяются: в общую статистику и детектор не входят.
                # Флаг ставится один раз при создании — дальше им управляют вручную
                # в «Сотрудниках», повторный sync его не перезатирает.
                await c.execute(
                    "UPDATE employees SET excluded = true "
                    "WHERE id = $1 AND EXISTS ("
                    "SELECT 1 FROM users u WHERE u.employee_id = $1 "
                    "AND u.role IN ('manager','admin'))",
                    eid
                )
        
        # Возвращаем всех сотрудников
        all_emps = await c.fetch(
            "SELECT id, full_name, normalized, excluded, created_at "
            "FROM employees ORDER BY full_name"
        )
        
        return {
            "created": created,
            "total": len(all_emps),
            "employees": [dict(e) for e in all_emps]
        }

@router.get("/")
async def list_employees(admin_user: dict = Depends(require_roles("admin", "manager"))):
    """Список всех сотрудников."""
    async with db.pool.acquire() as c:
        rows = await c.fetch(
            "SELECT e.id, e.full_name, e.excluded, "
            "       u.id as user_id, u.login, u.role, u.active "
            "FROM employees e "
            "LEFT JOIN users u ON u.employee_id = e.id "
            "ORDER BY e.full_name"
        )
        return [dict(r) for r in rows]

@router.patch("/{emp_id}")
async def update_employee(emp_id: int, excluded: bool,
                          admin_user: dict = Depends(require_roles("admin", "manager"))):
    """Обновить флаг исключения из статистики."""
    async with db.pool.acquire() as c:
        row = await c.fetchrow(
            "UPDATE employees SET excluded = $1 WHERE id = $2 RETURNING id, full_name",
            excluded, emp_id
        )
        if not row:
            raise HTTPException(404, "Сотрудник не найден")
        
        await db.audit(c, admin_user["id"], "user_update", "employee", row["full_name"],
                       f"{'Исключён' if excluded else 'Включён'} в статистику")
        return {"ok": True}
