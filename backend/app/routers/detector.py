"""Этап 5 (B1): общие пороги детектора и эпизоды из базы."""
from __future__ import annotations

import json
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from .. import db
from .. import detector as det
from ..deps import require_roles, require_user
from .data import BOUNDS_SQL, TZ_NAME, _operator_emp, mask_phone, _full_unmask, _dec

router = APIRouter(prefix="/api/v1/detector", tags=["detector"])

SEV_ORDER = "CASE severity WHEN 'critical' THEN 3 WHEN 'high' THEN 2 ELSE 1 END"


class SettingsIn(BaseModel):
    window_min: int = 60
    burst: int = 10
    critical: int = 20
    rapid_sec: int = 5
    purge_pct: int = 30
    min_events: int = 5
    exclude_managers: bool = True
    rules: dict = {"burst": True, "rapid": True, "chain": True, "purge": True}


class RecomputeIn(BaseModel):
    date_from: date | None = None
    date_to: date | None = None


def _validate(s: SettingsIn):
    if not (5 <= s.window_min <= 240):
        raise HTTPException(400, "Окно плотности: 5–240 минут")
    if not (2 <= s.burst <= 500):
        raise HTTPException(400, "Порог сбросов: 2–500")
    if s.critical < s.burst or s.critical > 2000:
        raise HTTPException(400, "Критический порог должен быть не меньше обычного")
    if not (1 <= s.rapid_sec <= 120):
        raise HTTPException(400, "Быстрая реакция: 1–120 секунд")
    if not (5 <= s.purge_pct <= 100):
        raise HTTPException(400, "Доля удалений: 5–100 %")
    if not (1 <= s.min_events <= 500):
        raise HTTPException(400, "Минимум событий: 1–500")
    for k in det.RULE_KEYS:
        if k in s.rules and not isinstance(s.rules[k], bool):
            raise HTTPException(400, f"Правило {k} должно быть true/false")


async def _bounds(c):
    b = await c.fetchrow(BOUNDS_SQL, TZ_NAME)
    return b["min_day"], b["max_day"]


@router.get("/settings")
async def get_settings(user: dict = Depends(require_user)):
    async with db.pool.acquire() as c:
        return await det.load_settings(c)


@router.put("/settings")
async def put_settings(body: SettingsIn, request: Request,
                       user: dict = Depends(require_roles("admin", "manager"))):
    _validate(body)
    rules = {k: bool(body.rules.get(k, True)) for k in det.RULE_KEYS}
    async with db.pool.acquire() as c:
        await c.execute(
            "UPDATE detector_settings SET window_min=$1, burst=$2, critical=$3, rapid_sec=$4, "
            "purge_pct=$5, min_events=$6, exclude_managers=$7, rules=$8::jsonb, "
            "updated_at=now(), updated_by=$9 WHERE id=1",
            body.window_min, body.burst, body.critical, body.rapid_sec,
            body.purge_pct, body.min_events, body.exclude_managers,
            json.dumps(rules), user["id"])
        st = await det.load_settings(c)
        d0, d1 = await _bounds(c)
        n = 0
        if d0 and d1:
            n = await det.recompute(c, d0, d1, st)
        await db.audit(c, user["id"], "detector_settings", "detector", "1",
                       f"Пороги: окно {body.window_min} мин, сбросов {body.burst}/{body.critical}, "
                       f"реакция <{body.rapid_sec} с, чистка {body.purge_pct}%; эпизодов: {n}",
                       request.client.host, request.headers.get("user-agent"))
    return {"settings": st, "episodes": n}


@router.post("/recompute")
async def recompute(body: RecomputeIn, request: Request,
                    user: dict = Depends(require_roles("admin", "manager"))):
    async with db.pool.acquire() as c:
        b0, b1 = await _bounds(c)
        d0 = body.date_from or b0
        d1 = body.date_to or b1
        if not d0 or not d1:
            return {"episodes": 0, "from": None, "to": None}
        if d0 > d1:
            d0, d1 = d1, d0
        st = await det.load_settings(c)
        n = await det.recompute(c, d0, d1, st)
        await db.audit(c, user["id"], "detector_recompute", "detector", f"{d0}..{d1}",
                       f"Пересчёт детектора: {n} эпизодов",
                       request.client.host, request.headers.get("user-agent"))
    return {"episodes": n, "from": d0, "to": d1}


@router.get("/episodes")
async def list_episodes(request: Request,
                        from_: date | None = Query(None, alias="from"),
                        to_: date | None = Query(None, alias="to"),
                        severity: str | None = None,
                        rule: str | None = None,
                        limit: int = 200, offset: int = 0,
                        user: dict = Depends(require_user)):
    limit = max(1, min(limit, 500))
    offset = max(0, offset)
    async with db.pool.acquire() as c:
        b0, b1 = await _bounds(c)
        d0, d1 = from_ or b0, to_ or b1
        if not d0 or not d1:
            return {"total": 0, "items": []}
        emp = await _operator_emp(c, user)
        if user["role"] == "operator" and emp is None:
            return {"total": 0, "items": []}
        where = ["day BETWEEN $1 AND $2"]
        args = [d0, d1]
        if severity:
            args.append(severity)
            where.append(f"severity = ${len(args)}")
        if rule:
            args.append(rule)
            where.append(f"rule = ${len(args)}")
        if user["role"] == "operator":
            args.append(emp)
            where.append(f"employee_id = ${len(args)}")
        cond = " AND ".join(where)
        total = await c.fetchval(f"SELECT count(*) FROM episodes WHERE {cond}", *args)
        args2 = args + [limit, offset]
        rows = await c.fetch(
            f"SELECT ep.id, ep.rule, ep.severity, ep.day, ep.start_ts, ep.end_ts, "
            f"       ep.event_count, ep.missed_count, ep.deleted_count, ep.avg_reaction_sec, "
            f"       ep.projects, ep.extra, ep.src_out, ep.src_mis, ep.computed_at, "
            f"       e.full_name AS employee "
            f"FROM episodes ep LEFT JOIN employees e ON e.id = ep.employee_id "
            f"WHERE {cond} ORDER BY {SEV_ORDER} DESC, ep.event_count DESC, ep.start_ts "
            f"LIMIT ${len(args2)-1} OFFSET ${len(args2)}", *args2)
    items = []
    for r in rows:
        d = dict(r)
        if isinstance(d.get("extra"), str):
            try:
                d["extra"] = json.loads(d["extra"])
            except ValueError:
                d["extra"] = {}
        items.append(d)
    return {"total": total, "items": items}


@router.get("/episodes/{episode_id}")
async def get_episode(episode_id: int, request: Request, unmask: int = 0,
                      user: dict = Depends(require_user)):
    async with db.pool.acquire() as c:
        ep = await c.fetchrow(
            "SELECT ep.*, e.full_name AS employee FROM episodes ep "
            "LEFT JOIN employees e ON e.id = ep.employee_id WHERE ep.id = $1", episode_id)
        if ep is None:
            raise HTTPException(404, "Эпизод не найден — возможно, изменились пороги")
        emp = await _operator_emp(c, user)
        if user["role"] == "operator" and ep["employee_id"] != emp:
            raise HTTPException(403, "Недостаточно прав")
        full = _full_unmask(user, unmask)
        rows = await c.fetch(
            "SELECT id, event_ts, phone_enc, project, task, result, reaction_sec, source "
            "FROM calls WHERE id = ANY($1::bigint[]) ORDER BY event_ts",
            ep["call_ids"] or [])
        if full:
            await db.audit(c, user["id"], "mask_off", "episode", str(episode_id),
                           f"Эпизод: просмотр полных номеров, {len(rows)} событий",
                           request.client.host, request.headers.get("user-agent"))
    d = dict(ep)
    if isinstance(d.get("extra"), str):
        try:
            d["extra"] = json.loads(d["extra"])
        except ValueError:
            d["extra"] = {}
    events = []
    for r in rows:
        e = dict(r)
        raw = _dec(e.pop("phone_enc"))
        e["phone"] = raw if full else mask_phone(raw)
        events.append(e)
    d["events"] = events
    d["masked"] = not full
    return d
