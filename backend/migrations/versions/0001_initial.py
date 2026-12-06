"""Начальная схема: этапы 2-5 (бывшие schema.sql + миграции v2-v5).

SQL выполняется по одиночным операторам: asyncpg не допускает
несколько команд в одном prepared statement.


Revision ID: 0001
Revises:
Create Date: 2026-12-05

"""
import re
from typing import Sequence, Union

from alembic import op

revision: str = "0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

BASE = r"""-- Oktell Pulse - базовая схема (бывший backend/app/schema.sql)

CREATE TABLE employees (
    id          bigserial PRIMARY KEY,
    full_name   text NOT NULL,
    normalized  text NOT NULL UNIQUE,
    excluded    boolean NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id            bigserial PRIMARY KEY,
    login         text NOT NULL UNIQUE,
    full_name     text NOT NULL,
    password_hash text NOT NULL,
    role          text NOT NULL CHECK (role IN ('admin','manager','operator')),
    active        boolean NOT NULL DEFAULT true,
    employee_id   bigint REFERENCES employees(id),
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
);

CREATE TABLE sessions (
    id          bigserial PRIMARY KEY,
    user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  bytea NOT NULL UNIQUE,
    issued_at   timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    remember    boolean NOT NULL DEFAULT false,
    ip          inet,
    user_agent  text,
    revoked_at  timestamptz
);
CREATE INDEX idx_sessions_user    ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE reports (
    id          bigserial PRIMARY KEY,
    type        text NOT NULL CHECK (type IN ('out','missed','hourly','ops','status','manual')),
    filename    text NOT NULL,
    file_hash   bytea NOT NULL,
    period_from date,
    period_to   date,
    row_count   integer NOT NULL DEFAULT 0,
    uploaded_by bigint NOT NULL REFERENCES users(id),
    uploaded_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_reports_hash  ON reports(file_hash);
CREATE INDEX idx_reports_uploaded ON reports(uploaded_at DESC);

CREATE TABLE calls (
    id           bigserial PRIMARY KEY,
    report_id    bigint NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    event_ts     timestamptz NOT NULL,
    phone        text NOT NULL,
    employee_id  bigint REFERENCES employees(id),
    project      text,
    task         text,
    result       text NOT NULL,
    reaction_sec integer,
    source       text NOT NULL DEFAULT 'out' CHECK (source IN ('out','missed','manual'))
);
CREATE INDEX idx_calls_report ON calls(report_id);
CREATE INDEX idx_calls_ts     ON calls(event_ts);
CREATE INDEX idx_calls_emp_ts ON calls(employee_id, event_ts);
CREATE INDEX idx_calls_result ON calls(result);

CREATE TABLE hourly_stats (
    id        bigserial PRIMARY KEY,
    report_id bigint NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    day       date NOT NULL,
    interval  text NOT NULL,
    total     integer NOT NULL,
    served    integer NOT NULL,
    lost      integer NOT NULL
);
CREATE INDEX idx_hourly_day ON hourly_stats(day);

CREATE TABLE ops_daily (
    id           bigserial PRIMARY KEY,
    report_id    bigint NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    employee_id  bigint REFERENCES employees(id),
    day          date NOT NULL,
    sys_sec      integer NOT NULL DEFAULT 0,
    break_sec    integer NOT NULL DEFAULT 0,
    inbound_sec  integer NOT NULL DEFAULT 0,
    outbound_sec integer NOT NULL DEFAULT 0,
    talk_sec     integer NOT NULL DEFAULT 0,
    utilization  smallint,
    out_sec      integer NOT NULL DEFAULT 0
);
CREATE INDEX idx_ops_day ON ops_daily(day);

CREATE TABLE status_log (
    id              bigserial PRIMARY KEY,
    report_id       bigint NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    event_ts        timestamptz NOT NULL,
    employee_id     bigint REFERENCES employees(id),
    status          text NOT NULL,
    prev_status_min integer
);
CREATE INDEX idx_status_emp_ts ON status_log(employee_id, event_ts);

CREATE TABLE audit_log (
    id          bigserial PRIMARY KEY,
    ts          timestamptz NOT NULL DEFAULT now(),
    actor_id    bigint REFERENCES users(id),
    action      text NOT NULL,
    target_type text,
    target_id   text,
    detail      text,
    ip          inet,
    user_agent  text
);
CREATE INDEX idx_audit_ts     ON audit_log(ts DESC);
CREATE INDEX idx_audit_action ON audit_log(action);

CREATE FUNCTION forbid_audit_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'audit_log is append-only'; END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_no_update BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();

CREATE TABLE episodes (
    id               bigserial PRIMARY KEY,
    rule             text NOT NULL CHECK (rule IN ('burst','rapid','chain','purge')),
    severity         text NOT NULL CHECK (severity IN ('medium','high','critical')),
    employee_id      bigint NOT NULL REFERENCES employees(id),
    day              date NOT NULL,
    start_ts         timestamptz NOT NULL,
    end_ts           timestamptz NOT NULL,
    event_count      integer NOT NULL,
    missed_count     integer NOT NULL DEFAULT 0,
    deleted_count    integer NOT NULL DEFAULT 0,
    avg_reaction_sec numeric(6,1),
    projects         text[],
    computed_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_episodes_emp_day ON episodes(employee_id, day);
CREATE INDEX idx_episodes_day     ON episodes(day);

CREATE TABLE detector_settings (
    id               integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    window_min       integer NOT NULL DEFAULT 60,
    burst            integer NOT NULL DEFAULT 10,
    critical         integer NOT NULL DEFAULT 20,
    rapid_sec        integer NOT NULL DEFAULT 5,
    purge_pct        integer NOT NULL DEFAULT 30,
    min_events       integer NOT NULL DEFAULT 5,
    exclude_managers boolean NOT NULL DEFAULT true,
    rules            jsonb NOT NULL DEFAULT '{"burst":true,"rapid":true,"chain":true,"purge":true}',
    updated_at       timestamptz NOT NULL DEFAULT now(),
    updated_by       bigint REFERENCES users(id)
);
INSERT INTO detector_settings(id) VALUES (1);

CREATE TABLE import_jobs (
    id          bigserial PRIMARY KEY,
    status      text NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued','parsing','validating','importing','done','failed')),
    filename    text NOT NULL,
    file_hash   bytea,
    report_type text,
    created_by  bigint NOT NULL REFERENCES users(id),
    created_at  timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    errors      jsonb
);
CREATE INDEX idx_jobs_created ON import_jobs(created_at DESC);

CREATE TABLE saved_views (
    id         bigserial PRIMARY KEY,
    user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       text NOT NULL,
    filter     jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, name)
);
"""

M2 = r"""-- Бывшая schema_v2.sql: связь users <-> employees через ФИО

CREATE OR REPLACE FUNCTION normalize_name(text) RETURNS text AS $$
  SELECT lower(trim(regexp_replace(
    replace(replace(replace($1, 'Ё', 'Е'), 'ё', 'е'), '  ', ' '),
    '\s+', ' ', 'g'
  )));
$$ LANGUAGE sql IMMUTABLE;

CREATE INDEX IF NOT EXISTS idx_employees_normalized ON employees(normalized);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_name='users' AND column_name='employee_id') THEN
    ALTER TABLE users ADD COLUMN employee_id bigint REFERENCES employees(id);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes
                 WHERE indexname='idx_users_employee_id_unique') THEN
    CREATE UNIQUE INDEX idx_users_employee_id_unique
    ON users(employee_id) WHERE employee_id IS NOT NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_normalized
ON users(normalize_name(full_name));

UPDATE users u
SET employee_id = e.id
FROM employees e
WHERE u.employee_id IS NULL
  AND normalize_name(u.full_name) = e.normalized;

CREATE OR REPLACE FUNCTION auto_link_employee() RETURNS trigger AS $$
BEGIN
  IF NEW.employee_id IS NULL THEN
    SELECT id INTO NEW.employee_id
    FROM employees
    WHERE normalized = normalize_name(NEW.full_name)
    LIMIT 1;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_auto_link_employee ON users;
CREATE TRIGGER trg_auto_link_employee
  BEFORE INSERT OR UPDATE OF full_name ON users
  FOR EACH ROW
  EXECUTE FUNCTION auto_link_employee();
"""

M3 = r"""-- Бывшая schema_v3.sql: индексы под фильтры + развязка FK для удаления учёток

DO $$
BEGIN
  IF to_regclass('public.calls') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_calls_project_ts ON calls(project, event_ts);
    CREATE INDEX IF NOT EXISTS idx_calls_result_ts  ON calls(result, event_ts);
    CREATE INDEX IF NOT EXISTS idx_calls_source     ON calls(source);
  END IF;

  IF to_regclass('public.hourly_stats') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_hourly_report ON hourly_stats(report_id);
  END IF;

  IF to_regclass('public.ops_daily') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_ops_report  ON ops_daily(report_id);
    CREATE INDEX IF NOT EXISTS idx_ops_emp_day ON ops_daily(employee_id, day);
  END IF;

  IF to_regclass('public.status_log') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_status_report ON status_log(report_id);
  END IF;

  IF to_regclass('public.reports') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_reports_type ON reports(type);
    ALTER TABLE reports ALTER COLUMN uploaded_by DROP NOT NULL;
    ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_uploaded_by_fkey;
    ALTER TABLE reports ADD CONSTRAINT reports_uploaded_by_fkey
      FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL;
  END IF;

  IF to_regclass('public.import_jobs') IS NOT NULL THEN
    ALTER TABLE import_jobs ALTER COLUMN created_by DROP NOT NULL;
    ALTER TABLE import_jobs DROP CONSTRAINT IF EXISTS import_jobs_created_by_fkey;
    ALTER TABLE import_jobs ADD CONSTRAINT import_jobs_created_by_fkey
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;
  END IF;

  IF to_regclass('public.detector_settings') IS NOT NULL THEN
    ALTER TABLE detector_settings DROP CONSTRAINT IF EXISTS detector_settings_updated_by_fkey;
    ALTER TABLE detector_settings ADD CONSTRAINT detector_settings_updated_by_fkey
      FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL;
    INSERT INTO detector_settings(id) VALUES (1) ON CONFLICT (id) DO NOTHING;
  END IF;

  IF to_regclass('public.audit_log') IS NOT NULL THEN
    ALTER TABLE audit_log DROP CONSTRAINT IF EXISTS audit_log_actor_id_fkey;
  END IF;
END $$;
"""

M4 = r"""-- Бывшая schema_v4.sql: материализация эпизодов детектора
DO $$
BEGIN
  IF to_regclass('public.episodes') IS NOT NULL THEN
    ALTER TABLE episodes ADD COLUMN IF NOT EXISTS call_ids bigint[];
    ALTER TABLE episodes ADD COLUMN IF NOT EXISTS extra jsonb NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE episodes ADD COLUMN IF NOT EXISTS src_out integer NOT NULL DEFAULT 0;
    ALTER TABLE episodes ADD COLUMN IF NOT EXISTS src_mis integer NOT NULL DEFAULT 0;
    CREATE UNIQUE INDEX IF NOT EXISTS ux_episodes_rule_emp_day
      ON episodes(rule, employee_id, day);
    CREATE INDEX IF NOT EXISTS idx_episodes_severity ON episodes(severity);
  END IF;
END $$;
"""

M5 = r"""-- Бывшая schema_v5.sql: ручные записи реестра (§8.2)
-- report_id допускает NULL: ручные записи не привязаны к загруженному отчёту.
-- ON DELETE CASCADE теперь не удаляет ручные записи вместе с отчётом;
-- включить их в retention-очистку (этап 6).
ALTER TABLE calls ALTER COLUMN report_id DROP NOT NULL;
"""


def _split_sql(sql: str) -> list[str]:
    """Делим скрипт на одиночные операторы: драйвер asyncpg не допускает
    несколько команд в одном prepared statement (см. миграцию 0002).
    Учитываем $-тела функций/DO-блоков и одинарные кавычки;
    построчные комментарии -- убираем, чтобы ';' в них не мешал."""
    lines = [ln for ln in sql.splitlines() if not ln.lstrip().startswith('--')]
    s = '\n'.join(lines)
    parts: list[str] = []
    buf: list[str] = []
    tag = ''
    in_q = False
    i, n = 0, len(s)
    while i < n:
        ch = s[i]
        if tag:
            if s.startswith(tag, i):
                buf.append(tag)
                i += len(tag)
                tag = ''
            else:
                buf.append(ch)
            i += 1
            continue
        if ch == "'":
            in_q = not in_q
            buf.append(ch)
            i += 1
            continue
        if not in_q and ch == '

def downgrade() -> None:
    raise NotImplementedError("Откат начальной схемы не предусмотрен: схема создаётся деплоем заново")
:
            m = re.match(r'\$[A-Za-z_]*\

def downgrade() -> None:
    raise NotImplementedError("Откат начальной схемы не предусмотрен: схема создаётся деплоем заново")
, s[i:])
            if m:
                tag = m.group(0)
                buf.append(tag)
                i += len(tag)
                continue
        buf.append(ch)
        if not in_q and ch == ';':
            stmt = ''.join(buf).strip()
            if stmt:
                parts.append(stmt)
            buf = []
        i += 1
    tail = ''.join(buf).strip()
    if tail:
        parts.append(tail)
    return parts


def upgrade() -> None:
    bind = op.get_bind()
    # Каждый оператор отдельно: multi-statement в prepared statement запрещён.
    # Выполнение всех операторов в одном exec_driver_sql падает на свежей БД.
    for chunk in (BASE, M2, M3, M4, M5):
        for stmt in _split_sql(chunk):
            bind.exec_driver_sql(stmt)


def downgrade() -> None:
    raise NotImplementedError("Откат начальной схемы не предусмотрен: схема создаётся деплоем заново")
