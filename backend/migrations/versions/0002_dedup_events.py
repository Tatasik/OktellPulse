"""Дедупликация событий: чистка накопленных дублей + уникальные индексы.

Дубли возникают, когда в базу попадают пересекающиеся выгрузки Oktell:
тот же период в другом файле — дедупликация по sha256 файла уже не спасает.
Ключ события: дата/время + оператор (одновременно один оператор не может
принимать разные звонки, телефон в ключ не нужен). Для calls добавлен
source: «исходящий» и «пропущенный» — разные выгрузки, пусть не мешают друг другу.

Важно: драйвер asyncpg не допускает несколько команд в одном prepared
statement, поэтому каждый оператор выполняется отдельно (см. STMTS).

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-06
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Каждый элемент — отдельный оператор: asyncpg запрещает несколько команд
# в одном prepared statement («в подготовленный оператор нельзя вставить
# несколько команд»).
STMTS = [
    # 1. Чистим дубли, оставляя самую раннюю запись (min(id)).
    """DELETE FROM calls c
       USING calls d
       WHERE c.id > d.id
         AND c.event_ts IS NOT DISTINCT FROM d.event_ts
         AND c.employee_id IS NOT DISTINCT FROM d.employee_id
         AND c.source = d.source""",
    """DELETE FROM hourly_stats a
       USING hourly_stats b
       WHERE a.id > b.id AND a.day = b.day AND a."interval" = b."interval\"""",
    """DELETE FROM ops_daily a
       USING ops_daily b
       WHERE a.id > b.id AND a.day = b.day
         AND a.employee_id IS NOT DISTINCT FROM b.employee_id""",
    """DELETE FROM status_log a
       USING status_log b
       WHERE a.id > b.id
         AND a.event_ts IS NOT DISTINCT FROM b.event_ts
         AND a.employee_id IS NOT DISTINCT FROM b.employee_id""",
    # 2. row_count отчётов приводим к фактическому числу строк после чистки.
    """UPDATE reports r
       SET row_count = (SELECT count(*) FROM calls c WHERE c.report_id = r.id)
       WHERE r.type IN ('out', 'missed', 'manual')""",
    """UPDATE reports r
       SET row_count = (SELECT count(*) FROM hourly_stats h WHERE h.report_id = r.id)
       WHERE r.type = 'hourly'""",
    """UPDATE reports r
       SET row_count = (SELECT count(*) FROM ops_daily o WHERE o.report_id = r.id)
       WHERE r.type = 'ops'""",
    """UPDATE reports r
       SET row_count = (SELECT count(*) FROM status_log s WHERE s.report_id = r.id)
       WHERE r.type = 'status'""",
    # 3. Эпизоды могли ссылаться на удалённые дубли (call_ids) — сбрасываем,
    #    после деплоя нужен пересчёт детектора: POST /api/v1/detector/recompute
    #    (или он выполнится автоматически при первом же импорте/удалении отчёта).
    "DELETE FROM episodes",
    # 4. Уникальные индексы: дубли больше не смогут попасть в базу — ни из CSV,
    #    ни повторной загрузкой пересекающихся выгрузок.
    "CREATE UNIQUE INDEX ux_calls_event_emp_src ON calls(event_ts, employee_id, source)",
    'CREATE UNIQUE INDEX ux_hourly_day_interval ON hourly_stats(day, "interval")',
    "CREATE UNIQUE INDEX ux_ops_emp_day         ON ops_daily(employee_id, day)",
    "CREATE UNIQUE INDEX ux_status_emp_ts       ON status_log(event_ts, employee_id)",
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STMTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    bind = op.get_bind()
    for idx in ("ux_calls_event_emp_src", "ux_hourly_day_interval",
                "ux_ops_emp_day", "ux_status_emp_ts"):
        bind.exec_driver_sql(f"DROP INDEX IF EXISTS {idx}")
