"""Этап 3: серверный импорт CSV-отчётов и хранение данных в PostgreSQL."""
import hashlib
import json
from datetime import date

from asyncpg.exceptions import UniqueViolationError
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile

from .. import config, db
from .. import detector as det
from .. import phone_crypto as pc
from ..csv_import import ParseError, parse_report
from ..deps import require_roles

router = APIRouter(prefix="/api/v1", tags=["reports"])


async def _resolve_employees(c, names):
    """ФИО → employees.id. Нормализация (ё→е, регистр, пробелы) на стороне БД."""
    ids, fresh = {}, []
    for name in names:
        row = await c.fetchrow(
            "SELECT id FROM employees WHERE normalized = normalize_name($1)", name)
        if row:
            ids[name] = row["id"]
            continue
        eid = await c.fetchval(
            "INSERT INTO employees(full_name, normalized) VALUES($1, normalize_name($1)) "
            "ON CONFLICT (normalized) DO NOTHING RETURNING id", name)
        if eid is None:
            eid = await c.fetchval(
                "SELECT id FROM employees WHERE normalized = normalize_name($1)", name)
        else:
            fresh.append(name)
        ids[name] = eid
    return ids, fresh


async def _insert_rows(c, rid, parsed, emp_ids):
    """Загрузка строк отчёта: COPY во временную таблицу, затем
    INSERT ... ON CONFLICT DO NOTHING по уникальным индексам
    (миграции 0002/0003; ключ calls — дата/время + оператор, без источника).

    С 8.7 номер шифруется при записи: phone_enc (AES-256-GCM) + phone_hash
    (HMAC цифр для точного поиска) + phone_last4 (общий поиск q).

    Дубли пропускаются молча: событие уже есть в базе (пересекающиеся выгрузки)
    или повторено внутри самого файла. Возвращает число пропущенных дублей.
    """
    if not parsed.rows:
        return 0
    if parsed.type in ("out", "missed"):
        recs = []
        for r in parsed.rows:
            phone = r["phone"] or ""
            digits = pc.digits_only(phone)
            recs.append((rid, r["event_ts"], pc.encrypt(phone), pc.hash_digits(digits),
                         pc.last4_digits(digits), emp_ids.get(r["employee"]),
                         r["project"], r["task"], r["result"], r["reaction_sec"],
                         parsed.type))
        await c.execute(
            "CREATE TEMP TABLE imp_calls(report_id bigint, event_ts timestamptz, "
            "phone_enc text, phone_hash bytea, phone_last4 text, employee_id bigint, "
            "project text, task text, result text, reaction_sec integer, source text) "
            "ON COMMIT DROP")
        await c.copy_records_to_table(
            "imp_calls", records=recs,
            columns=["report_id", "event_ts", "phone_enc", "phone_hash", "phone_last4",
                     "employee_id", "project", "task", "result", "reaction_sec", "source"])
        ins = await c.fetchval(
            "WITH ins AS ("
            "INSERT INTO calls(report_id, event_ts, phone_enc, phone_hash, phone_last4, "
            "                  employee_id, project, task, result, reaction_sec, source) "
            "SELECT report_id, event_ts, phone_enc, phone_hash, phone_last4, employee_id, "
            "       project, task, result, reaction_sec, source FROM imp_calls "
            "ON CONFLICT (event_ts, employee_id) DO NOTHING RETURNING 1) "
            "SELECT count(*) FROM ins")
        return len(recs) - int(ins or 0)
    elif parsed.type == "hourly":
        recs = [(rid, r["day"], r["interval"], r["total"], r["served"], r["lost"])
                for r in parsed.rows]
        await c.execute(
            "CREATE TEMP TABLE imp_hourly(report_id bigint, day date, interval text, "
            "total integer, served integer, lost integer) ON COMMIT DROP")
        await c.copy_records_to_table(
            "imp_hourly", records=recs,
            columns=["report_id", "day", "interval", "total", "served", "lost"])
        ins = await c.fetchval(
            "WITH ins AS ("
            "INSERT INTO hourly_stats(report_id, day, interval, total, served, lost) "
            "SELECT report_id, day, interval, total, served, lost FROM imp_hourly "
            "ON CONFLICT (day, interval) DO NOTHING RETURNING 1) "
            "SELECT count(*) FROM ins")
        return len(recs) - int(ins or 0)
    elif parsed.type == "ops":
        recs = [(rid, emp_ids.get(r["employee"]), r["day"], r["sys_sec"], r["break_sec"],
                 r["inbound_sec"], r["outbound_sec"], r["talk_sec"], r["utilization"], r["out_sec"])
                for r in parsed.rows]
        await c.execute(
            "CREATE TEMP TABLE imp_ops(report_id bigint, employee_id bigint, day date, "
            "sys_sec integer, break_sec integer, inbound_sec integer, outbound_sec integer, "
            "talk_sec integer, utilization smallint, out_sec integer) ON COMMIT DROP")
        await c.copy_records_to_table(
            "imp_ops", records=recs,
            columns=["report_id", "employee_id", "day", "sys_sec", "break_sec",
                     "inbound_sec", "outbound_sec", "talk_sec", "utilization", "out_sec"])
        ins = await c.fetchval(
            "WITH ins AS ("
            "INSERT INTO ops_daily(report_id, employee_id, day, sys_sec, break_sec, "
            "                      inbound_sec, outbound_sec, talk_sec, utilization, out_sec) "
            "SELECT report_id, employee_id, day, sys_sec, break_sec, inbound_sec, "
            "       outbound_sec, talk_sec, utilization, out_sec FROM imp_ops "
            "ON CONFLICT (employee_id, day) DO NOTHING RETURNING 1) "
            "SELECT count(*) FROM ins")
        return len(recs) - int(ins or 0)
    elif parsed.type == "status":
        recs = [(rid, r["event_ts"], emp_ids.get(r["employee"]), r["status"], r["prev_status_min"])
                for r in parsed.rows]
        await c.execute(
            "CREATE TEMP TABLE imp_status(report_id bigint, event_ts timestamptz, "
            "employee_id bigint, status text, prev_status_min integer) ON COMMIT DROP")
        await c.copy_records_to_table(
            "imp_status", records=recs,
            columns=["report_id", "event_ts", "employee_id", "status", "prev_status_min"])
        ins = await c.fetchval(
            "WITH ins AS ("
            "INSERT INTO status_log(report_id, event_ts, employee_id, status, prev_status_min) "
            "SELECT report_id, event_ts, employee_id, status, prev_status_min FROM imp_status "
            "ON CONFLICT (event_ts, employee_id) DO NOTHING RETURNING 1) "
            "SELECT count(*) FROM ins")
        return len(recs) - int(ins or 0)
    return 0


async def _fail_job(c, job_id, reason):
    await c.execute(
        "UPDATE import_jobs SET status='failed', finished_at=now(), errors=$2::jsonb WHERE id=$1",
        job_id, json.dumps({"errors": [{"reason": reason}]}, ensure_ascii=False))


@router.post("/reports/import", status_code=201)
async def import_report(request: Request,
                        file: UploadFile = File(...),
                        day: str | None = Form(None),
                        user: dict = Depends(require_roles("admin", "manager"))):
    limit = config.MAX_UPLOAD_MB * 1024 * 1024
    raw = await file.read(limit + 1)
    if len(raw) > limit:
        raise HTTPException(413, f"Файл больше {config.MAX_UPLOAD_MB} МБ — разбейте выгрузку на части")
    if not raw:
        raise HTTPException(400, "Файл пуст")

    filename = file.filename or "report.csv"
    digest = hashlib.sha256(raw).digest()

    day_hint = None
    if day:
        try:
            day_hint = date.fromisoformat(day)
        except ValueError:
            raise HTTPException(400, "Дата отчёта должна быть в формате YYYY-MM-DD")

    async with db.pool.acquire() as c:
        dup = await c.fetchrow("SELECT id, filename FROM reports WHERE file_hash = $1", digest)
        if dup:
            raise HTTPException(409, f"Этот файл уже импортирован (отчёт #{dup['id']}: {dup['filename']}). "
                                     "Удалите прежний отчёт, чтобы загрузить заново.")

        job_id = await c.fetchval(
            "INSERT INTO import_jobs(status, filename, file_hash, created_by) "
            "VALUES('parsing', $1, $2, $3) RETURNING id",
            filename, digest, user["id"])

        try:
            parsed = parse_report(raw, day_hint)
        except ParseError as e:
            await _fail_job(c, job_id, str(e))
            raise HTTPException(400, str(e))

        await c.execute("UPDATE import_jobs SET status='importing', report_type=$2 WHERE id=$1",
                        job_id, parsed.type)

        dups = 0
        try:
            async with c.transaction():
                emp_ids, fresh = await _resolve_employees(c, parsed.employees)
                rid = await c.fetchval(
                    "INSERT INTO reports(type, filename, file_hash, period_from, period_to, "
                    "                    row_count, uploaded_by) "
                    "VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
                    parsed.type, filename, digest, parsed.period_from, parsed.period_to,
                    len(parsed.rows), user["id"])
                dups = await _insert_rows(c, rid, parsed, emp_ids)
        except UniqueViolationError:
            await _fail_job(c, job_id, "дубликат содержимого файла")
            raise HTTPException(409, "Отчёт с таким содержимым уже есть в базе")
        except Exception as e:
            await _fail_job(c, job_id, f"ошибка записи: {e}")
            raise HTTPException(500, f"Ошибка записи в базу: {e}")

        await c.execute(
            "UPDATE import_jobs SET status='done', finished_at=now(), errors=$2::jsonb WHERE id=$1",
            job_id, json.dumps({"errors": parsed.errors, "warnings": parsed.warnings,
                                "duplicates": dups}, ensure_ascii=False))

        # §8.2: синхронный пересчёт эпизодов детектора за период отчёта.
        # События в calls добавляют только отчёты типов out/missed.
        ep = 0
        if parsed.type in ("out", "missed") and parsed.period_from and parsed.period_to:
            st = await det.load_settings(c)
            ep = await det.recompute(c, parsed.period_from, parsed.period_to, st)

        await db.audit(c, user["id"], "report_import", "report", str(rid),
                       f"{filename}: {len(parsed.rows)} записей, тип {parsed.type}, "
                       f"дублей пропущено: {dups}, "
                       f"эпизодов после пересчёта: {ep}",
                       request.client.host, request.headers.get("user-agent"))

    return {
        "job_id": job_id,
        "report": {
            "id": rid, "filename": filename, "type": parsed.type,
            "row_count": len(parsed.rows),
            "period_from": parsed.period_from, "period_to": parsed.period_to,
        },
        "total_rows": parsed.total_rows,
        "skipped": parsed.skipped,
        "duplicates": dups,
        "errors": parsed.errors,
        "warnings": parsed.warnings,
        "episodes": ep,
        "employees": {"total": len(parsed.employees), "new": fresh},
    }


@router.get("/reports")
async def list_reports(limit: int = 100, offset: int = 0,
                       user: dict = Depends(require_roles("admin", "manager"))):
    limit = max(1, min(limit, 500))
    offset = max(0, offset)
    async with db.pool.acquire() as c:
        total = await c.fetchval("SELECT count(*) FROM reports")
        rows = await c.fetch(
            "SELECT r.id, r.type, r.filename, r.period_from, r.period_to, r.row_count, "
            "       r.uploaded_at, coalesce(u.login, '—') AS uploaded_by "
            "FROM reports r LEFT JOIN users u ON u.id = r.uploaded_by "
            "ORDER BY r.uploaded_at DESC, r.id DESC LIMIT $1 OFFSET $2",
            limit, offset)
    return {"total": total, "items": [dict(r) for r in rows]}


@router.delete("/reports/{report_id}")
async def delete_report(report_id: int, request: Request,
                        user: dict = Depends(require_roles("admin", "manager"))):
    async with db.pool.acquire() as c:
        row = await c.fetchrow(
            "SELECT id, filename, row_count, type, period_from, period_to "
            "FROM reports WHERE id = $1", report_id)
        if row is None:
            raise HTTPException(404, "Отчёт не найден")
        await c.execute("DELETE FROM reports WHERE id = $1", report_id)
        # §8.2: записи отчёта удалены каскадом — пересчитываем эпизоды за его период.
        ep = 0
        if row["type"] in ("out", "missed") and row["period_from"] and row["period_to"]:
            st = await det.load_settings(c)
            ep = await det.recompute(c, row["period_from"], row["period_to"], st)
        await db.audit(c, user["id"], "report_delete", "report", str(report_id),
                       f"Удалён отчёт «{row['filename']}» ({row['row_count']} записей), "
                       f"эпизодов после пересчёта: {ep}",
                       request.client.host, request.headers.get("user-agent"))
    return {"ok": True, "episodes": ep}


@router.get("/data/summary")
async def data_summary(user: dict = Depends(require_roles("admin", "manager"))):
    """Сводка по серверной базе — для проверки импорта."""
    async with db.pool.acquire() as c:
        row = await c.fetchrow(
            "SELECT (SELECT count(*) FROM reports)      AS reports, "
            "       (SELECT count(*) FROM calls)        AS calls, "
            "       (SELECT count(*) FROM hourly_stats) AS hourly, "
            "       (SELECT count(*) FROM ops_daily)    AS ops, "
            "       (SELECT count(*) FROM status_log)   AS status, "
            "       (SELECT count(*) FROM employees)    AS employees, "
            "       (SELECT min(event_ts) FROM calls)   AS first_event, "
            "       (SELECT max(event_ts) FROM calls)   AS last_event")
    return dict(row)


@router.get("/import-jobs")
async def import_jobs(limit: int = 50, user: dict = Depends(require_roles("admin"))):
    limit = max(1, min(limit, 200))
    async with db.pool.acquire() as c:
        rows = await c.fetch(
            "SELECT j.id, j.status, j.filename, j.report_type, j.created_at, j.finished_at, "
            "       j.errors, coalesce(u.login, '—') AS created_by "
            "FROM import_jobs j LEFT JOIN users u ON u.id = j.created_by "
            "ORDER BY j.id DESC LIMIT $1", limit)
    items = []
    for r in rows:
        d = dict(r)
        if isinstance(d.get("errors"), str):
            try:
                d["errors"] = json.loads(d["errors"])
            except ValueError:
                pass
        items.append(d)
    return items
