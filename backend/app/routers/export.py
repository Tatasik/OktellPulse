"""Этап 8.4: серверный CSV-экспорт реестра и раскрытие конкретного номера.

Раскрытие номера (unmask) и экспорт с полными номерами — только admin/manager,
обязательно с причиной, которая попадает в append-only audit_log. Раскрытие и
экспорт ограничены по частоте (на пользователя).
"""
import csv
import io
import time

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel

from .. import db
from ..deps import require_roles
from .data import SORT_MAP, _bounds, _mask, _naive, _parse_day, _phone, _range

router = APIRouter(prefix="/api/v1", tags=["export"])

RATE_MAX = 60          # раскрытий/экспортов с полными номерами на пользователя
RATE_WINDOW = 3600     # за час
_rate: dict[str, list[float]] = {}


def _rate_hit(key: str) -> None:
    now = time.monotonic()
    fresh = [t for t in _rate.get(key, []) if now - t < RATE_WINDOW]
    if len(fresh) >= RATE_MAX:
        raise HTTPException(429, "Слишком много раскрытий номеров за час. Обратитесь к администратору, если это системная задача")
    fresh.append(now)
    _rate[key] = fresh


def _require_reason(reason) -> str:
    r = (reason or "").strip()
    if len(r) < 5:
        raise HTTPException(400, "Укажите причину (не короче 5 символов) — она попадёт в журнал аудита")
    return r


class RevealIn(BaseModel):
    reason: str


@router.post("/calls/{call_id}/reveal")
async def reveal_call(call_id: int, body: RevealIn, request: Request,
                      user: dict = Depends(require_roles("admin", "manager"))):
    """Раскрыть номер одной конкретной записи. Причина обязательна, аудит пишется."""
    reason = _require_reason(body.reason)
    _rate_hit("reveal:" + str(user["id"]))
    async with db.pool.acquire() as c:
        row = await c.fetchrow("SELECT id, phone FROM calls WHERE id = $1", call_id)
        if row is None:
            raise HTTPException(404, "Запись не найдена")
        await db.audit(c, user["id"], "mask_off", "call", str(call_id),
                       "Раскрыт номер конкретной записи. Причина: " + reason,
                       request.client.host, request.headers.get("user-agent"))
    return {"id": row["id"], "phone": row["phone"]}


@router.get("/export/calls")
async def export_calls(request: Request,
                       from_: str | None = Query(None, alias="from"),
                       to: str | None = None,
                       day: str | None = None,
                       report: int | None = None,
                       ids: str | None = None,
                       emp: str | None = None,
                       proj: str | None = None,
                       res: str | None = None,
                       q: str | None = None,
                       sort: str = "t",
                       dir: int = -1,
                       unmask: int = 0,
                       reason: str | None = None,
                       user: dict = Depends(require_roles("admin", "manager"))):
    """CSV реестра. Фильтры те же, что у /calls; unmask=1 требует причину."""
    full = False
    export_reason = None
    if unmask:
        export_reason = _require_reason(reason)
        _rate_hit("export:" + str(user["id"]))
        full = True

    order = SORT_MAP.get(sort, "c.event_ts")
    direction = "ASC" if dir > 0 else "DESC"

    async with db.pool.acquire() as c:
        conds, args = [], []
        if ids:
            try:
                id_list = [int(x) for x in ids.split(",") if x.strip()]
            except ValueError:
                raise HTTPException(400, "ids: ожидается список чисел через запятую")
            if not id_list:
                raise HTTPException(400, "ids: пустой список")
            args.append(id_list)
            conds.append("c.id = ANY($" + str(len(args)) + "::bigint[])")
        elif report is not None:
            args.append(report)
            conds.append("c.report_id = $" + str(len(args)))
        else:
            d_day = _parse_day(day, "day")
            if d_day is not None:
                from .data import TZKEY
                args.extend([TZKEY, d_day])
                conds.append("(c.event_ts AT TIME ZONE $" + str(len(args) - 1) + ")::date = $" + str(len(args)))
            else:
                bmin, bmax = await _bounds(c)
                d_from = _parse_day(from_, "from") or bmin
                d_to = _parse_day(to, "to") or bmax
                if d_from > d_to:
                    d_from, d_to = d_to, d_from
                a, b = _range(d_from, d_to)
                args.extend([a, b])
                conds.append("c.event_ts >= $" + str(len(args) - 1) + " AND c.event_ts <= $" + str(len(args)))

        if emp:
            args.append(emp)
            conds.append("e.full_name = $" + str(len(args)))
        if proj:
            args.append(proj)
            conds.append("c.project = $" + str(len(args)))
        if res:
            args.append([x for x in res.split(",") if x])
            conds.append("c.result = ANY($" + str(len(args)) + "::text[])")
        if q and q.strip():
            args.append("%" + q.strip() + "%")
            i = len(args)
            conds.append("(e.full_name ILIKE $" + str(i) + " OR c.project ILIKE $" + str(i)
                         + " OR c.task ILIKE $" + str(i) + " OR c.result ILIKE $" + str(i)
                         + " OR c.phone ILIKE $" + str(i) + ")")

        where = " AND ".join(conds) if conds else "TRUE"
        join = "LEFT JOIN employees e ON e.id = c.employee_id"
        rows = await c.fetch(
            "SELECT c.id, c.event_ts, c.phone, e.full_name AS emp, "
            "       c.project, c.task, c.result, c.reaction_sec "
            "FROM calls c " + join + " WHERE " + where +
            " ORDER BY " + order + " " + direction + ", c.id DESC LIMIT 100000", *args)

        await db.audit(c, user["id"], "export", "calls", None,
                       "Экспорт реестра: " + str(len(rows)) + " строк; номера "
                       + ("ПОЛНЫЕ" if full else "замаскированы")
                       + (("; причина: " + export_reason) if export_reason else ""),
                       request.client.host, request.headers.get("user-agent"))

    def safe(v) -> str:
        s = "" if v is None else str(v)
        if s and s[0] in "=+-@\t\r":
            s = "'" + s
        if any(ch in s for ch in '";\n\r'):
            s = '"' + s.replace('"', '""') + '"'
        return s

    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";", lineterminator="\r\n")
    w.writerow(["Дата", "Время", "Сотрудник", "Проект", "Задача", "Результат", "Реакция (сек)", "Номер"])
    for r in rows:
        iso = _naive(r["event_ts"])
        w.writerow([iso[:10], iso[11:], r["emp"] or "—", r["project"] or "—",
                    r["task"] or "—", r["result"], r["reaction_sec"] or 0,
                    _phone(r["phone"], full)])
    filename = "oktell_selected.csv" if ids else "oktell_events.csv"
    body = "\ufeff" + buf.getvalue()
    return Response(content=body, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": "attachment; filename=\"" + filename + "\""})

