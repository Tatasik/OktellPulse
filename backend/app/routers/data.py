"""Этап 3 (A2): чтение серверных данных.

/data      — снапшот за период в формате фронтенда (дашборды, детектор, кабинет)
/data/bounds — границы доступных данных
/calls     — реестр с серверными фильтрами, сортировкой и пагинацией

Время отдаётся в TZ проекта без offset (naive ISO): отчёты Oktell содержат
локальное время КЦ, и все клиенты должны видеть одинаковые часы и дни.
Номера маскируются на сервере; полный номер — только admin/manager + аудит.
С 8.7 номера в БД зашифрованы (phone_enc): расшифровка — здесь, перед
маскированием; поиск по номеру — по phone_hash, общий q — по phone_last4.
"""
from datetime import date, datetime, time
import time as systime

from asyncpg.exceptions import UniqueViolationError
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from .. import db
from .. import detector as det
from .. import phone_crypto as pc
from ..csv_import import TZ
from ..deps import require_roles, require_user

router = APIRouter(prefix="/api/v1", tags=["data"])

TZKEY = str(TZ)
MAX_SNAPSHOT = 100_000
MAX_PAGE = 500

SORT_MAP = {
    "t": "c.event_ts",
    "emp": "e.full_name",
    "proj": "c.project",
    "task": "c.task",
    "res": "c.result",
    "rea": "c.reaction_sec",
}


def _naive(dt: datetime) -> str:
    """timestamptz → локальное время проекта без offset."""
    return dt.astimezone(TZ).replace(tzinfo=None).isoformat(timespec="seconds")


def _mask(phone: str) -> str:
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())
    if len(digits) >= 4:
        return "*" * (len(digits) - 4) + digits[-4:]
    return digits or "—"


def _phone(raw: str, full: bool) -> str:
    return (raw or "—") if full else _mask(raw)


def _dec(enc: str | None) -> str:
    """Расшифровка номера из БД (8.7). Сбой ключа → пустая строка (маска «—»)."""
    return pc.decrypt_safe(enc or "")


def _q_condition(conds: list, args: list, qs: str) -> None:
    """Общий поиск q (8.7). Цифровой запрос (только цифры/разделители, ≥4 цифр) —
    по phone_last4, т.е. по последним 4 цифрам номера; поиск по середине номера
    невозможен — полный номер в БД зашифрован. Иначе ILIKE по ФИО/проекту/
    задаче/результату. Точный поиск по полному номеру — параметр phone."""
    qd = pc.digits_only(qs)
    if qd and set(qs) <= set("0123456789 +()-"):
        if len(qd) >= 4:
            args.append(pc.last4_digits(qd))
            conds.append(f"c.phone_last4 = ${len(args)}")
    else:
        args.append("%" + qs + "%")
        i = len(args)
        conds.append(f"(e.full_name ILIKE ${i} OR c.project ILIKE ${i} "
                     f"OR c.task ILIKE ${i} OR c.result ILIKE ${i})")


async def _bounds(c):
    row = await c.fetchrow(
        "SELECT min(d) AS a, max(d) AS b FROM ("
        "  SELECT (event_ts AT TIME ZONE $1)::date AS d FROM calls"
        "  UNION ALL SELECT day FROM hourly_stats"
        "  UNION ALL SELECT day FROM ops_daily"
        "  UNION ALL SELECT (event_ts AT TIME ZONE $1)::date FROM status_log"
        ") t", TZKEY)
    a, b = row["a"], row["b"]
    if a is None:
        today = datetime.now(TZ).date()
        return today, today
    return a, b


def _parse_day(s: str | None, label: str) -> date | None:
    if not s:
        return None
    try:
        return date.fromisoformat(s)
    except ValueError:
        raise HTTPException(400, f"{label}: ожидается дата YYYY-MM-DD")


def _range(d_from: date, d_to: date):
    return (datetime.combine(d_from, time.min, tzinfo=TZ),
            datetime.combine(d_to, time.max, tzinfo=TZ))


async def _operator_employee(c, user):
    """Для оператора — его employee_id (или None, если учётка не привязана)."""
    if user["role"] != "operator":
        return None
    return await c.fetchval("SELECT employee_id FROM users WHERE id = $1", user["id"])


# --- Окно раскрытия номеров (8.4b): admin/manager открывает окно на 5 минут,
# срок считает сервер (источник истины), фронтенд только показывает отсчёт.
# Пока окно активно, snapshot/calls/эпизоды/экспорт отдают полные номера.
UNMASK_WINDOW_SEC = 300
_unmask_grants: dict[int, float] = {}  # user_id -> unix-время окончания окна


def _unmask_left(user) -> int:
    if user["role"] not in ("admin", "manager"):
        return 0
    left = int(_unmask_grants.get(user["id"], 0.0) - systime.time())
    if left <= 0:
        _unmask_grants.pop(user["id"], None)
        return 0
    return left


def _full_unmask(user, unmask: int) -> bool:
    """Полные номера — только при активном окне раскрытия (fail-closed)."""
    return bool(unmask) and _unmask_left(user) > 0

# ---------- Общие константы и утилиты для других роутеров ----------
import os
from zoneinfo import ZoneInfo

TZ_NAME = os.getenv("TZ", "Europe/Moscow")
TZ = ZoneInfo(TZ_NAME)

BOUNDS_SQL = """
SELECT min(d) AS min_day, max(d) AS max_day FROM (
    SELECT (event_ts AT TIME ZONE $1)::date AS d FROM calls
    UNION ALL SELECT day FROM hourly_stats
    UNION ALL SELECT day FROM ops_daily
    UNION ALL SELECT (event_ts AT TIME ZONE $1)::date FROM status_log
) x
"""

def mask_phone(p) -> str:
    """Маскирует номер: оставляет последние 4 цифры."""
    s = "".join(ch for ch in str(p or "") if ch.isdigit())
    if len(s) >= 4:
        return "*" * (len(s) - 4) + s[-4:]
    return s or "—"

async def _operator_emp(c, user):
    """Возвращает employee_id для оператора или None для других ролей."""
    if user["role"] != "operator":
        return None
    return await c.fetchval("SELECT employee_id FROM users WHERE id = $1", user["id"])

@router.get("/data/bounds")
async def data_bounds(user: dict = Depends(require_user)):
    async with db.pool.acquire() as c:
        a, b = await _bounds(c)
    return {"min": a.isoformat(), "max": b.isoformat(), "tz": TZKEY}


@router.post("/unmask/start")
async def unmask_start(request: Request, user: dict = Depends(require_roles("admin", "manager"))):
    """Открыть окно раскрытия номеров на 5 минут (аудит: mask_off)."""
    until = systime.time() + UNMASK_WINDOW_SEC
    _unmask_grants[user["id"]] = until
    async with db.pool.acquire() as c:
        await db.audit(c, user["id"], "mask_off", "calls", None,
                       "Открыто окно раскрытия номеров на 5 минут: полные номера "
                       "в снапшоте, реестре, эпизодах детектора и экспорте",
                       request.client.host, request.headers.get("user-agent"))
    return {"active": True, "left": UNMASK_WINDOW_SEC,
            "until": datetime.fromtimestamp(until, TZ).isoformat(timespec="seconds")}


@router.post("/unmask/stop")
async def unmask_stop(request: Request, user: dict = Depends(require_roles("admin", "manager"))):
    """Закрыть окно раскрытия раньше срока (аудит: mask_on)."""
    had = _unmask_grants.pop(user["id"], None) is not None
    if had:
        async with db.pool.acquire() as c:
            await db.audit(c, user["id"], "mask_on", "calls", None,
                           "Окно раскрытия закрыто вручную — номера снова замаскированы",
                           request.client.host, request.headers.get("user-agent"))
    return {"active": False}


@router.get("/unmask/status")
async def unmask_status(user: dict = Depends(require_user)):
    left = _unmask_left(user)
    return {"active": left > 0, "left": left}


@router.get("/data")
async def snapshot(request: Request,
                   from_: str | None = Query(None, alias="from"),
                   to: str | None = None,
                   unmask: int = 0,
                   user: dict = Depends(require_user)):
    full = _full_unmask(user, unmask)
    async with db.pool.acquire() as c:
        bmin, bmax = await _bounds(c)
        d_from = _parse_day(from_, "from") or bmin
        d_to = _parse_day(to, "to") or bmax
        if d_from > d_to:
            d_from, d_to = d_to, d_from
        a, b = _range(d_from, d_to)
        op_emp = await _operator_employee(c, user)

        if user["role"] == "operator" and op_emp is None:
            return {"bounds": {"min": bmin.isoformat(), "max": bmax.isoformat()},
                    "from": d_from.isoformat(), "to": d_to.isoformat(),
                    "reports": [], "calls": [], "hourly": [], "ops": [], "status": [],
                    "employees": [], "truncated": False,
                    "note": "Учётная запись не привязана к сотруднику — данных нет"}

        # --- события ---
        args = [a, b]
        cond = "c.event_ts >= $1 AND c.event_ts <= $2"
        if op_emp is not None:
            args.append(op_emp)
            cond += f" AND c.employee_id = ${len(args)}"
        args.append(MAX_SNAPSHOT + 1)
        calls = await c.fetch(
            "SELECT c.id, c.report_id, c.event_ts, c.phone_enc, e.full_name AS emp, "
            "       c.project, c.task, c.result, c.reaction_sec, c.source "
            "FROM calls c LEFT JOIN employees e ON e.id = c.employee_id "
            f"WHERE {cond} ORDER BY c.event_ts, c.id LIMIT ${len(args)}", *args)
        truncated = len(calls) > MAX_SNAPSHOT
        calls = calls[:MAX_SNAPSHOT]

        # --- почасовая ---
        hourly = await c.fetch(
            "SELECT id, report_id, day, interval, total, served, lost "
            "FROM hourly_stats WHERE day >= $1 AND day <= $2 ORDER BY day, interval",
            d_from, d_to)

        # --- работа операторов ---
        args = [d_from, d_to]
        cond = "o.day >= $1 AND o.day <= $2"
        if op_emp is not None:
            args.append(op_emp)
            cond += f" AND o.employee_id = ${len(args)}"
        ops = await c.fetch(
            "SELECT o.id, o.report_id, o.day, e.full_name AS name, o.sys_sec, o.break_sec, "
            "       o.inbound_sec, o.outbound_sec, o.talk_sec, o.utilization, o.out_sec "
            "FROM ops_daily o LEFT JOIN employees e ON e.id = o.employee_id "
            f"WHERE {cond} ORDER BY o.day, e.full_name", *args)

        # --- статусы ---
        args = [a, b]
        cond = "s.event_ts >= $1 AND s.event_ts <= $2"
        if op_emp is not None:
            args.append(op_emp)
            cond += f" AND s.employee_id = ${len(args)}"
        status = await c.fetch(
            "SELECT s.id, s.report_id, s.event_ts, e.full_name AS name, s.status, s.prev_status_min "
            "FROM status_log s LEFT JOIN employees e ON e.id = s.employee_id "
            f"WHERE {cond} ORDER BY s.event_ts", *args)

        # --- отчёты и справочник ---
        if op_emp is not None:
            reports = []  # оператору список отчётов не нужен
        else:
            reports = await c.fetch(
                "SELECT id, type, filename, period_from, period_to, row_count, uploaded_at "
                "FROM reports ORDER BY uploaded_at DESC, id DESC")
        if op_emp is not None:
            employees = await c.fetch(
                "SELECT e.id, e.full_name, e.excluded, coalesce(u.role,'operator') AS role "
                "FROM employees e LEFT JOIN users u ON u.employee_id = e.id "
                "WHERE e.id = $1", op_emp)
        else:
            employees = await c.fetch(
                "SELECT e.id, e.full_name, e.excluded, coalesce(u.role,'operator') AS role "
                "FROM employees e LEFT JOIN users u ON u.employee_id = e.id "
                "ORDER BY e.full_name")

    return {
        "bounds": {"min": bmin.isoformat(), "max": bmax.isoformat()},
        "from": d_from.isoformat(), "to": d_to.isoformat(), "tz": TZKEY,
        "truncated": truncated, "unmasked": full, "unmask_left": _unmask_left(user),
        "calls": [{
            "id": r["id"], "rid": r["report_id"], "t": _naive(r["event_ts"]),
            "phone": _phone(_dec(r["phone_enc"]), full), "emp": r["emp"] or "—",
            "proj": r["project"] or "—", "task": r["task"] or "—",
            "res": r["result"], "rea": r["reaction_sec"] or 0, "src": r["source"],
        } for r in calls],
        "hourly": [{
            "id": r["id"], "rid": r["report_id"], "day": r["day"].isoformat(),
            "range": r["interval"], "total": r["total"], "served": r["served"], "lost": r["lost"],
        } for r in hourly],
        "ops": [{
            "id": r["id"], "rid": r["report_id"], "day": r["day"].isoformat(),
            "name": r["name"] or "—", "sys": r["sys_sec"], "brk": r["break_sec"],
            "inb": r["inbound_sec"], "outb": r["outbound_sec"], "talk": r["talk_sec"],
            "util": r["utilization"] or 0, "out": r["out_sec"],
        } for r in ops],
        "status": [{
            "id": r["id"], "rid": r["report_id"], "t": _naive(r["event_ts"]),
            "name": r["name"] or "—", "st": r["status"], "prev": r["prev_status_min"] or 0,
        } for r in status],
        "reports": [{
            "id": r["id"], "name": r["filename"], "type": r["type"],
            "up": _naive(r["uploaded_at"]),
            "from": r["period_from"].isoformat() if r["period_from"] else None,
            "to": r["period_to"].isoformat() if r["period_to"] else None,
            "rows": r["row_count"], "seed": False,
        } for r in reports],
        "employees": [{
            "id": r["id"], "name": r["full_name"], "role": r["role"], "excluded": r["excluded"],
        } for r in employees],
    }


@router.get("/calls")
async def calls_list(request: Request,
                     from_: str | None = Query(None, alias="from"),
                     to: str | None = None,
                     day: str | None = None,
                     report: int | None = None,
                     emp: str | None = None,
                     proj: str | None = None,
                     res: list[str] | None = Query(None),
                     q: str | None = None,
                     sort: str = "t",
                     dir: int = -1,
                     limit: int = 25,
                     offset: int = 0,
                     exclude: int = 0,
                     phone: str | None = Query(None),
                     unmask: int = 0,
                     user: dict = Depends(require_user)):
    full = _full_unmask(user, unmask)
    # Оператор видит только свои записи (фильтр по op_emp ниже),
    # admin/manager — весь реестр.

    limit = max(1, min(limit, MAX_PAGE))
    offset = max(0, offset)
    order = SORT_MAP.get(sort, "c.event_ts")
    direction = "ASC" if dir > 0 else "DESC"

    async with db.pool.acquire() as c:
        bmin, bmax = await _bounds(c)
        op_emp = await _operator_employee(c, user)
        if user["role"] == "operator" and op_emp is None:
            return {"total": 0, "items": [], "limit": limit, "offset": offset}

        conds, args = [], []
        d_day = _parse_day(day, "day")
        digits = "".join(ch for ch in (phone or "") if ch.isdigit())
        if digits:
            # Точный поиск по номеру — по phone_hash от одних цифр (8.7),
            # по всей базе, период не применяется.
            if user["role"] == "operator":
                raise HTTPException(403, "Поиск по номеру доступен руководителю и администратору")
            args.append(pc.hash_digits(digits))
            conds.append(f"c.phone_hash = ${len(args)}")
        elif report is not None:
            args.append(report)
            conds.append(f"c.report_id = ${len(args)}")
        elif d_day is not None:
            args.append(TZKEY)
            tz_i = len(args)
            args.append(d_day)
            conds.append(f"(c.event_ts AT TIME ZONE ${tz_i})::date = ${len(args)}")
        else:
            d_from = _parse_day(from_, "from") or bmin
            d_to = _parse_day(to, "to") or bmax
            if d_from > d_to:
                d_from, d_to = d_to, d_from
            a, b = _range(d_from, d_to)
            args.extend([a, b])
            conds.append(f"c.event_ts >= ${len(args)-1} AND c.event_ts <= ${len(args)}")

        if op_emp is not None:
            args.append(op_emp)
            conds.append(f"c.employee_id = ${len(args)}")
        elif emp:
            args.append(emp)
            conds.append(f"e.full_name = ${len(args)}")
        if proj:
            args.append(proj)
            conds.append(f"c.project = ${len(args)}")
        if res:
            args.append(res)
            conds.append(f"c.result = ANY(${len(args)}::text[])")
        if exclude:
            conds.append("NOT coalesce(e.excluded, false)")
        if q and q.strip():
            _q_condition(conds, args, q.strip())

        where = " AND ".join(conds) if conds else "TRUE"
        join = "LEFT JOIN employees e ON e.id = c.employee_id"
        total = await c.fetchval(f"SELECT count(*) FROM calls c {join} WHERE {where}", *args)

        args.append(limit)
        lim_i = len(args)
        args.append(offset)
        off_i = len(args)
        rows = await c.fetch(
            "SELECT c.id, c.report_id, c.event_ts, c.phone_enc, e.full_name AS emp, "
            "       c.project, c.task, c.result, c.reaction_sec, c.source "
            f"FROM calls c {join} WHERE {where} "
            f"ORDER BY {order} {direction}, c.id DESC LIMIT ${lim_i} OFFSET ${off_i}", *args)

    return {
        "total": total, "limit": limit, "offset": offset, "unmasked": full,
        "unmask_left": _unmask_left(user),
        "items": [{
            "id": r["id"], "rid": r["report_id"], "t": _naive(r["event_ts"]),
            "phone": _phone(_dec(r["phone_enc"]), full), "emp": r["emp"] or "—",
            "proj": r["project"] or "—", "task": r["task"] or "—",
            "res": r["result"], "rea": r["reaction_sec"] or 0, "src": r["source"],
        } for r in rows],
    }


def is_staff(user) -> bool:
    return user["role"] in ("admin", "manager")


# ---------- CRUD записей реестра + автопересчёт детектора (§8.2) ----------
class CallIn(BaseModel):
    event_ts: str
    employee: str
    project: str = "—"
    task: str = "—"
    result: str | None = None
    reaction_sec: int = 0
    phone: str | None = None  # используется только при создании


class BulkDeleteIn(BaseModel):
    ids: list[int]


def _parse_event_ts(s: str) -> datetime:
    """Наивная локальная строка из datetime-local → timestamptz в TZ проекта."""
    try:
        dt = datetime.fromisoformat(s)
    except ValueError:
        raise HTTPException(400, "Дата и время: ожидается ISO-формат YYYY-MM-DDTHH:MM:SS")
    if dt.tzinfo is None:
        return dt.replace(tzinfo=TZ)
    return dt.astimezone(TZ)


async def _resolve_employee_id(c, name: str) -> int:
    row = await c.fetchrow(
        "SELECT id FROM employees WHERE normalized = normalize_name($1)", name.strip())
    if row is None:
        raise HTTPException(400, f"Сотрудник «{name}» не найден в справочнике")
    return row["id"]


async def _recompute_days(c, days) -> int:
    """Пересчёт эпизодов детектора за затронутые дни (синхронно, данные малы)."""
    uniq = sorted({d for d in days if d is not None})
    if not uniq:
        return 0
    st = await det.load_settings(c)
    ep = 0
    for d in uniq:
        ep += await det.recompute(c, d, d, st)
    return ep


@router.post("/calls", status_code=201)
async def call_create(body: CallIn, request: Request,
                      user: dict = Depends(require_roles("admin", "manager"))):
    if not (0 <= body.reaction_sec <= 9999):
        raise HTTPException(400, "Время реакции: 0–9999 секунд")
    ts = _parse_event_ts(body.event_ts)
    phone = "".join(ch for ch in (body.phone or "") if ch.isdigit())
    if not phone:
        raise HTTPException(400, "Укажите телефон: только цифры, например 79001234567")
    async with db.pool.acquire() as c, c.transaction():
        emp_id = await _resolve_employee_id(c, body.employee)
        try:
            cid = await c.fetchval(
                "INSERT INTO calls(report_id, event_ts, phone_enc, phone_hash, phone_last4, "
                "                employee_id, project, task, result, reaction_sec, source) "
                "VALUES(NULL, $1, $2, $3, $4, $5, $6, $7, $8, $9, 'manual') RETURNING id",
                ts, pc.encrypt(phone), pc.hash_digits(phone), pc.last4_digits(phone),
                emp_id, body.project, body.task, body.result, body.reaction_sec)
        except UniqueViolationError:
            raise HTTPException(
                409, "Дубликат: у этого оператора уже есть событие в эту секунду "
                     "(дата/время + оператор должны быть уникальны)")
        ep = await _recompute_days(c, [ts.astimezone(TZ).date()])
        await db.audit(c, user["id"], "call_create", "call", str(cid),
                       f"Создана запись вручную ({body.employee}, {body.project}); "
                       f"эпизодов после пересчёта: {ep}",
                       request.client.host, request.headers.get("user-agent"))
    return {"ok": True, "id": cid, "episodes": ep}


@router.patch("/calls/{call_id}")
async def call_update(call_id: int, body: CallIn, request: Request,
                      user: dict = Depends(require_roles("admin", "manager"))):
    if not (0 <= body.reaction_sec <= 9999):
        raise HTTPException(400, "Время реакции: 0–9999 секунд")
    ts = _parse_event_ts(body.event_ts)
    async with db.pool.acquire() as c, c.transaction():
        row = await c.fetchrow("SELECT id FROM calls WHERE id = $1", call_id)
        if row is None:
            raise HTTPException(404, "Запись не найдена")
        emp_id = await _resolve_employee_id(c, body.employee)
        old_day = await c.fetchval(
            "SELECT (event_ts AT TIME ZONE $1)::date FROM calls WHERE id = $2", TZKEY, call_id)
        try:
            await c.execute(
                "UPDATE calls SET event_ts=$1, employee_id=$2, project=$3, task=$4, "
                "result=$5, reaction_sec=$6 WHERE id=$7",
                ts, emp_id, body.project, body.task, body.result, body.reaction_sec, call_id)
        except UniqueViolationError:
            raise HTTPException(
                409, "Дубликат: у этого оператора уже есть событие в эту секунду "
                     "(дата/время + оператор должны быть уникальны)")
        ep = await _recompute_days(c, [old_day, ts.astimezone(TZ).date()])
        await db.audit(c, user["id"], "call_update", "call", str(call_id),
                       f"Изменена запись вручную ({body.employee}, {body.project}); "
                       f"эпизодов после пересчёта: {ep}",
                       request.client.host, request.headers.get("user-agent"))
    return {"ok": True, "episodes": ep}


@router.delete("/calls/{call_id}")
async def call_delete(call_id: int, request: Request,
                      user: dict = Depends(require_roles("admin", "manager"))):
    async with db.pool.acquire() as c, c.transaction():
        row = await c.fetchrow(
            "SELECT id, employee_id, result, "
            "       (event_ts AT TIME ZONE $1)::date AS day "
            "FROM calls WHERE id = $2", TZKEY, call_id)
        if row is None:
            raise HTTPException(404, "Запись не найдена")
        await c.execute("DELETE FROM calls WHERE id = $1", call_id)
        ep = await _recompute_days(c, [row["day"]])
        await db.audit(c, user["id"], "call_delete", "call", str(call_id),
                       f"Удалена запись (id {call_id}); эпизодов после пересчёта: {ep}",
                       request.client.host, request.headers.get("user-agent"))
    return {"ok": True, "episodes": ep}


@router.post("/calls/bulk-delete")
async def calls_bulk_delete(body: BulkDeleteIn, request: Request,
                            user: dict = Depends(require_roles("admin", "manager"))):
    if not body.ids:
        return {"ok": True, "deleted": 0, "episodes": 0}
    async with db.pool.acquire() as c, c.transaction():
        rows = await c.fetch(
            "SELECT id, (event_ts AT TIME ZONE $1)::date AS day "
            "FROM calls WHERE id = ANY($2::bigint[])", TZKEY, body.ids)
        if not rows:
            raise HTTPException(404, "Записи не найдены")
        await c.execute("DELETE FROM calls WHERE id = ANY($1::bigint[])",
                        [r["id"] for r in rows])
        ep = await _recompute_days(c, [r["day"] for r in rows])
        await db.audit(c, user["id"], "call_bulk_delete", "call", None,
                       f"Массовое удаление записей: {len(rows)}; "
                       f"эпизодов после пересчёта: {ep}",
                       request.client.host, request.headers.get("user-agent"))
    return {"ok": True, "deleted": len(rows), "episodes": ep}
