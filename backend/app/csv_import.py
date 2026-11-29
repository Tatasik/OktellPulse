"""Разбор CSV-отчётов Oktell на сервере (этап 3).

Логика повторяет клиентский парсер: те же заголовки, те же форматы дат,
та же нормализация результатов. Отличия: полноценный разбор кавычек и
переносов строк внутри полей, отчёт об ошибках по строкам, жёсткие лимиты.
"""
from __future__ import annotations

import csv
import io
import os
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from zoneinfo import ZoneInfo

TZ = ZoneInfo(os.getenv("TZ", "Europe/Moscow"))
MAX_ROWS = 200_000
MAX_FIELD = 4096
MAX_KEPT = 200

RESULTS = (
    "Успех",
    "Пропуск оператором",
    "Удален оператором",
    "Не отвечает",
    "Занято",
    "Оператор отсутствует",
    "Отбой из дозванивающихся",
    "Неопределен",
)
UNKNOWN_RESULT = "Неопределен"


class ParseError(Exception):
    """Файл не может быть импортирован целиком."""


@dataclass
class Parsed:
    type: str
    rows: list = field(default_factory=list)
    employees: list = field(default_factory=list)
    period_from: date | None = None
    period_to: date | None = None
    skipped: int = 0
    errors: list = field(default_factory=list)
    warnings: list = field(default_factory=list)
    total_rows: int = 0


def decode(raw: bytes) -> str:
    for enc in ("utf-8-sig", "cp1251"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


_DATE_RE = re.compile(r"(\d{1,2})\.(\d{1,2})\.(\d{4})")
_TIME_RE = re.compile(r"(\d{1,2}):(\d{2})(?::(\d{2}))?")
_INT_RE = re.compile(r"-?\d+")


def parse_ts(d: str, t: str | None = None) -> datetime | None:
    m = _DATE_RE.search(d or "")
    if not m:
        return None
    tm = _TIME_RE.search(t or "") or _TIME_RE.search(d or "")
    hh, mi, ss = 0, 0, 0
    if tm:
        hh, mi = int(tm.group(1)), int(tm.group(2))
        ss = int(tm.group(3)) if tm.group(3) else 0
    try:
        return datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)),
                        hh, mi, ss, tzinfo=TZ)
    except ValueError:
        return None


def int_or_zero(s: str) -> int:
    m = _INT_RE.search((s or "").replace(" ", "").replace("\u00a0", ""))
    return int(m.group(0)) if m else 0


def dur_sec(s: str) -> int:
    s = (s or "").strip()
    if not s:
        return 0
    parts = s.split(":")
    try:
        if len(parts) == 3:
            return int(parts[0]) * 3600 + int(parts[1]) * 60 + int(float(parts[2]))
        if len(parts) == 2:
            return int(parts[0]) * 60 + int(parts[1])
    except ValueError:
        return 0
    return int_or_zero(s)


def proj_of_task(task: str) -> str:
    t = (task or "").strip()
    if ":" in t[1:]:
        return t.split(":")[0].strip()
    if re.search(r"ИСКРА-ВЭКТ", t, re.I):
        return "ИСКРА-ВЭКТ"
    if re.search(r"ТЕЛИНКОМ", t, re.I):
        return "Telincom"
    return (t.split(" ")[0] if t else "") or "—"


def norm_result(r: str) -> str:
    return r if r in RESULTS else UNKNOWN_RESULT


def detect_type(headers: list[str]) -> str | None:
    s = set(headers)
    if "Номер абонента" in s and "Результат звонка" in s:
        return "missed"
    if "Номер" in s and "Результат обработки" in s:
        return "out"
    if {"int", "total", "served", "lost"} <= s:
        return "hourly"
    if "загруженность" in s and ("Всистеме" in s or "В системе" in s):
        return "ops"
    if "Статус" in s and "Время в прошлом статусе" in s:
        return "status"
    return None


def _read_table(text: str):
    first = text.split("\n", 1)[0]
    sep, best = ";", first.count(";")
    for cand in (",", "\t"):
        n = first.count(cand)
        if n > best:
            best, sep = n, cand
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=sep, quotechar='"')
    rows = [r for r in reader if any((c or "").strip() for c in r)]
    if len(rows) < 2:
        raise ParseError("файл пуст или содержит только заголовок")
    headers = [(h or "").strip() for h in rows[0]]
    return headers, rows[1:]


def parse_report(raw: bytes, day_hint: date | None = None) -> Parsed:
    headers, data = _read_table(decode(raw))
    rtype = detect_type(headers)
    if rtype is None:
        raise ParseError("Тип отчёта не распознан. Заголовки файла: " + "; ".join(headers))
    if len(data) > MAX_ROWS:
        raise ParseError(f"Строк больше лимита {MAX_ROWS}: {len(data)}. Разбейте выгрузку на части.")
    if rtype in ("hourly", "ops") and day_hint is None:
        raise ParseError("В этом отчёте нет дат — укажите дату отчёта (поле day, формат YYYY-MM-DD).")

    ix = {h: i for i, h in enumerate(headers)}
    out = Parsed(type=rtype, total_rows=len(data))
    seen: dict[str, bool] = {}

    def g(row, name):
        i = ix.get(name)
        if i is None or i >= len(row):
            return ""
        return (row[i] or "").strip()[:MAX_FIELD]

    def err(n, reason):
        out.skipped += 1
        if len(out.errors) < MAX_KEPT:
            out.errors.append({"row": n, "reason": reason})

    def warn(n, reason):
        if len(out.warnings) < MAX_KEPT:
            out.warnings.append({"row": n, "reason": reason})

    def eat(ts):
        d = ts.date()
        if out.period_from is None or d < out.period_from:
            out.period_from = d
        if out.period_to is None or d > out.period_to:
            out.period_to = d

    def emp(name):
        if name and name not in seen:
            seen[name] = True
            out.employees.append(name)
        return name

    for n, row in enumerate(data, start=2):
        if rtype == "out":
            ts = parse_ts(g(row, "Дата"))
            if ts is None:
                err(n, "не разобрана дата")
                continue
            task = g(row, "Задача") or "—"
            name = emp(g(row, "Пользователь") or "—")
            raw_res = g(row, "Результат обработки")
            res = norm_result(raw_res)
            if res != raw_res:
                warn(n, f"неизвестный результат «{raw_res}» → «{res}»")
            out.rows.append({
                "event_ts": ts, "phone": g(row, "Номер"), "employee": name,
                "project": proj_of_task(task), "task": task, "result": res,
                "reaction_sec": int_or_zero(g(row, "Время реакции (сек)")),
            })
            eat(ts)

        elif rtype == "missed":
            ts = parse_ts(g(row, "Дата"), g(row, "Время"))
            if ts is None:
                err(n, "не разобрана дата")
                continue
            task = g(row, "Задача") or "—"
            name = emp(g(row, "Оператор") or "—")
            raw_res = g(row, "Результат звонка")
            res = norm_result(raw_res)
            if res != raw_res:
                warn(n, f"неизвестный результат «{raw_res}» → «{res}»")
            out.rows.append({
                "event_ts": ts, "phone": g(row, "Номер абонента"), "employee": name,
                "project": g(row, "Проект") or proj_of_task(task), "task": task,
                "result": res, "reaction_sec": dur_sec(g(row, "Время ожидания в очереди")),
            })
            eat(ts)

        elif rtype == "hourly":
            interval = g(row, "int")
            if not interval:
                err(n, "пустой интервал")
                continue
            out.rows.append({
                "day": day_hint, "interval": interval,
                "total": int_or_zero(g(row, "total")),
                "served": int_or_zero(g(row, "served")),
                "lost": int_or_zero(g(row, "lost")),
            })
            out.period_from = out.period_to = day_hint

        elif rtype == "ops":
            name = g(row, "Оператор")
            if not name:
                err(n, "пустой оператор")
                continue
            if "БЩЕЕ ВРЕМЯ" in name.upper():
                out.skipped += 1
                continue
            emp(name)
            sys_col = "Всистеме" if "Всистеме" in ix else "В системе"
            util = int_or_zero(g(row, "загруженность"))
            if util < 0 or util > 100:
                warn(n, f"загруженность вне 0–100: {util}")
                util = max(0, min(100, util))
            out.rows.append({
                "day": day_hint, "employee": name,
                "sys_sec": dur_sec(g(row, sys_col)),
                "break_sec": dur_sec(g(row, "перерыв")),
                "inbound_sec": dur_sec(g(row, "вход")),
                "outbound_sec": dur_sec(g(row, "исход")),
                "talk_sec": dur_sec(g(row, "разговоре")),
                "utilization": util,
                "out_sec": dur_sec(g(row, "внеКЦ")),
            })
            out.period_from = out.period_to = day_hint

        elif rtype == "status":
            ts = parse_ts(g(row, "Дата"), g(row, "Время"))
            if ts is None:
                err(n, "не разобрана дата")
                continue
            name = emp(g(row, "Оператор") or "—")
            prev_raw = g(row, "Время в прошлом статусе")
            prev = 0 if "меньше" in prev_raw.lower() else int_or_zero(prev_raw)
            status = g(row, "Статус")
            if not status:
                err(n, "пустой статус")
                continue
            out.rows.append({
                "event_ts": ts, "employee": name,
                "status": status, "prev_status_min": prev,
            })
            eat(ts)

    if not out.rows:
        raise ParseError(f"Не удалось разобрать ни одной строки (пропущено {out.skipped}). "
                         "Проверьте формат файла.")
    return out
