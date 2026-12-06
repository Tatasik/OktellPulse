"""Этап 8.4b: серверный CSV-экспорт реестра.

Полные номера в экспорте — только admin/manager и только пока активно окно
раскрытия (грант на сервере, data.py); каждый экспорт пишется в append-only
audit_log. Экспорт с полными номерами ограничен по частоте (на пользователя).
"""
import csv
import io
import time

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response

from .. import db
from ..deps import require_roles
from .data import SORT_MAP, _bounds, _naive, _parse_day, _phone, _range, _full_unmask

router = APIRouter(prefix="/api/v1", tags=["export"])

RATE_MAX = 60          # экспортов с полными номерами на пользователя
RATE_WINDOW = 3600     # за час
_rate: dict[str, list[float]] = {}


def _rate_hit(key: str) -> None:
    now = time.monotonic()
    fresh = [t for t in _rate.get(key, []) if now - t < RATE_WINDOW]
    if len(fresh) >= RATE_MAX:
        raise HTTPException(429, "Слишком много раскрытий номеров за час. Обратитесь к администратору, если это системная задача")
    fresh.append(now)
    _rate[key] = fresh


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
                       user: dict = Depends(require_roles("admin", "manager"))):
    """CSV реестра. Фильтры те же, что у /calls; полные номера — только в окне раскрытия."""
    full = _full_unmask(user, unmask)
    if full:
        _rate_hit("export:" + str(user["id"]))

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
                       + ("ПОЛНЫЕ (окно раскрытия)" if full else "замаскированы"),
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

