"""Этап 5 (B1): детектор аномалий на сервере.

Правила повторяют клиентские: burst / rapid / chain / purge.
Пороги — общие для команды (detector_settings), результат — в таблице episodes.
Группировка по дням идёт в локальной зоне (TZ), а не в UTC.
"""
from __future__ import annotations

import json
import os
from datetime import date
from zoneinfo import ZoneInfo

TZ_NAME = os.getenv("TZ", "Europe/Moscow")
TZ = ZoneInfo(TZ_NAME)

RES_MISS = "Пропуск оператором"
RES_DEL = "Удален оператором"
BAD = {RES_MISS, RES_DEL}
RULE_KEYS = ("burst", "rapid", "chain", "purge")

DEFAULTS = {
    "window_min": 60, "burst": 10, "critical": 20,
    "rapid_sec": 5, "purge_pct": 30, "min_events": 5,
    "exclude_managers": True,
    "rules": {"burst": True, "rapid": True, "chain": True, "purge": True},
}

CALLS_SQL = """
SELECT c.id, c.event_ts, c.employee_id, e.full_name AS emp,
       c.project, c.result, c.reaction_sec, c.source
FROM calls c LEFT JOIN employees e ON e.id = c.employee_id
WHERE (c.event_ts AT TIME ZONE $1)::date BETWEEN $2 AND $3
  AND (NOT $4::boolean OR coalesce(e.excluded, false) = false)
ORDER BY c.event_ts
"""

INSERT_SQL = """
INSERT INTO episodes(rule, severity, employee_id, day, start_ts, end_ts,
                     event_count, missed_count, deleted_count, avg_reaction_sec,
                     projects, call_ids, extra, src_out, src_mis, computed_at)
VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15, now())
"""


async def load_settings(c) -> dict:
    row = await c.fetchrow("SELECT * FROM detector_settings WHERE id = 1")
    if row is None:
        await c.execute("INSERT INTO detector_settings(id) VALUES (1) ON CONFLICT (id) DO NOTHING")
        row = await c.fetchrow("SELECT * FROM detector_settings WHERE id = 1")
    d = dict(row) if row else {}
    out = dict(DEFAULTS)
    for k in ("window_min", "burst", "critical", "rapid_sec", "purge_pct", "min_events"):
        if d.get(k) is not None:
            out[k] = int(d[k])
    out["exclude_managers"] = bool(d.get("exclude_managers", True))
    rules = d.get("rules")
    if isinstance(rules, str):
        try:
            rules = json.loads(rules)
        except ValueError:
            rules = {}
    merged = dict(DEFAULTS["rules"])
    if isinstance(rules, dict):
        for k in RULE_KEYS:
            if k in rules:
                merged[k] = bool(rules[k])
    out["rules"] = merged
    out["updated_at"] = d.get("updated_at")
    out["updated_by"] = d.get("updated_by")
    return out


def _best_window(items, window_ms):
    best, l = None, 0
    for r in range(len(items)):
        while items[r]["ms"] - items[l]["ms"] > window_ms:
            l += 1
        n = r - l + 1
        if best is None or n > best["n"]:
            best = {"n": n, "i": l, "j": r}
    return best


def _episode(rule, sev, emp_id, name, day, evs, extra):
    dele = sum(1 for e in evs if e["result"] == RES_DEL)
    projs = {}
    for e in evs:
        p = e["project"] or "—"
        projs[p] = projs.get(p, 0) + 1
    pl = sorted(projs, key=lambda p: (-projs[p], p))
    avg = sum(e["rea"] for e in evs) / len(evs)
    return {
        "rule": rule, "severity": sev, "employee_id": emp_id, "employee": name,
        "day": day, "start_ts": evs[0]["dt"], "end_ts": evs[-1]["dt"],
        "event_count": len(evs), "missed_count": len(evs) - dele, "deleted_count": dele,
        "avg": round(avg, 1), "projects": pl, "call_ids": [e["id"] for e in evs],
        "extra": extra,
        "src_out": sum(1 for e in evs if e["source"] == "out"),
        "src_mis": sum(1 for e in evs if e["source"] == "missed"),
    }


def detect_groups(groups, st):
    eps = []
    rules = st["rules"]
    for (eid, name, day), items in groups.items():
        items.sort(key=lambda x: x["ms"])
        bad = [x for x in items if x["result"] in BAD]
        if not bad:
            continue

        if rules.get("burst"):
            best = _best_window(bad, st["window_min"] * 60000)
            if best and best["n"] >= st["burst"]:
                sev = "critical" if best["n"] >= st["critical"] else "high"
                eps.append(_episode("burst", sev, eid, name, day,
                                    bad[best["i"]:best["j"] + 1],
                                    {"win": st["window_min"]}))

        if rules.get("rapid") and len(bad) >= st["min_events"]:
            avg = sum(x["rea"] for x in bad) / len(bad)
            if avg < st["rapid_sec"]:
                eps.append(_episode("rapid", "medium", eid, name, day, bad,
                                    {"avg": round(avg, 2),
                                     "fast": sum(1 for x in bad if x["rea"] <= 2)}))

        if rules.get("chain"):
            dele = [x for x in bad if x["result"] == RES_DEL]
            if len(dele) >= 3:
                best = _best_window(dele, 600000)
                if best and best["n"] >= 3:
                    eps.append(_episode("chain", "high", eid, name, day,
                                        dele[best["i"]:best["j"] + 1], {}))

        if rules.get("purge") and len(items) >= 10:
            dele = [x for x in items if x["result"] == RES_DEL]
            share = len(dele) / len(items) * 100
            if dele and share >= st["purge_pct"]:
                eps.append(_episode("purge", "high", eid, name, day, dele,
                                    {"share": round(share, 1), "total": len(items)}))
    return eps


async def recompute(c, d0: date, d1: date, st: dict) -> int:
    rows = await c.fetch(CALLS_SQL, TZ_NAME, d0, d1, st["exclude_managers"])
    groups = {}
    for r in rows:
        if r["employee_id"] is None:
            continue
        dt = r["event_ts"].astimezone(TZ)
        key = (r["employee_id"], r["emp"] or "—", dt.date())
        groups.setdefault(key, []).append({
            "id": r["id"], "dt": dt, "ms": int(dt.timestamp() * 1000),
            "result": r["result"], "rea": int(r["reaction_sec"] or 0),
            "project": r["project"], "source": r["source"],
        })
    eps = detect_groups(groups, st)
    async with c.transaction():
        await c.execute("DELETE FROM episodes WHERE day BETWEEN $1 AND $2", d0, d1)
        for e in eps:
            await c.execute(INSERT_SQL,
                            e["rule"], e["severity"], e["employee_id"], e["day"],
                            e["start_ts"], e["end_ts"], e["event_count"],
                            e["missed_count"], e["deleted_count"], e["avg"],
                            e["projects"], e["call_ids"],
                            json.dumps(e["extra"], ensure_ascii=False),
                            e["src_out"], e["src_mis"])
    return len(eps)
