"""Дедупликация calls: source убран из ключа уникальности.

Практика 8.5 показала: Oktell пишет одно и то же физическое событие и в
выгрузку «исходящие», и в «пропущенные» — одинаковое дата/время и оператор,
а «Реакция» различается из-за разной семантики поля (время реакции против
времени ожидания в очереди). Ключ 0002 (event_ts, employee_id, source)
такие пары пропускал. Возвращаем ключ из постановки 8.5:
(event_ts, employee_id) — без источника.

После деплоя нужен пересчёт детектора: POST /api/v1/detector/recompute
(или он выполнится автоматически при первом же импорте/удалении отчёта).

Важно: драйвер asyncpg не допускает несколько команд в одном prepared
statement, поэтому каждый оператор выполняется отдельно (см. 0002).

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-07
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

STMTS = [
    # 1. Cross-source дубли: одно время + один оператор, оставляем min(id).
    """DELETE FROM calls a
       USING calls b
       WHERE a.id > b.id
         AND a.event_ts IS NOT DISTINCT FROM b.event_ts
         AND a.employee_id IS NOT DISTINCT FROM b.employee_id""",
    # 2. row_count отчётов — к фактическому числу строк после чистки.
    """UPDATE reports r
       SET row_count = (SELECT count(*) FROM calls c WHERE c.report_id = r.id)
       WHERE r.type IN ('out', 'missed', 'manual')""",
    # 3. Эпизоды могли ссылаться на удалённые строки (call_ids) — сбрасываем.
    "DELETE FROM episodes",
    # 4. Ключ уникальности без source.
    "DROP INDEX IF EXISTS ux_calls_event_emp_src",
    "CREATE UNIQUE INDEX ux_calls_event_emp ON calls(event_ts, employee_id)",
]


def upgrade() -> None:
    bind = op.get_bind()
    for stmt in STMTS:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    bind = op.get_bind()
    # Удалённые cross-source дубли восстановлению не подлежат.
    bind.exec_driver_sql("DROP INDEX IF EXISTS ux_calls_event_emp")
    bind.exec_driver_sql(
        "CREATE UNIQUE INDEX ux_calls_event_emp_src ON calls(event_ts, employee_id, source)")
