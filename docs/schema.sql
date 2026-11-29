-- Oktell Pulse — черновик схемы PostgreSQL 19
-- Статус: НА ОБСУЖДЕНИЕ (этап 1). Миграции переведём на Alembic с этапа 2.
-- Соответствует модели localStorage прототипа (см. PROD_AUDIT.md).

-- ============================================================
-- Сотрудники колл-центра (приходят из CSV Oktell; не обязаны иметь логины)
CREATE TABLE employees (
    id          bigserial PRIMARY KEY,
    full_name   text NOT NULL,
    normalized  text NOT NULL UNIQUE,          -- lower(btrim(full_name)) для сопоставления из CSV
    excluded    boolean NOT NULL DEFAULT false,-- исключён из статистики (переключатель «В статистике»)
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- Пользователи системы
CREATE TABLE users (
    id            bigserial PRIMARY KEY,
    login         text NOT NULL UNIQUE,
    full_name     text NOT NULL,
    password_hash text NOT NULL,               -- Argon2id (этап 2)
    role          text NOT NULL CHECK (role IN ('admin','manager','operator')),
    active        boolean NOT NULL DEFAULT true,
    employee_id   bigint REFERENCES employees(id), -- связь для личного кабинета оператора
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
);

-- ============================================================
-- Сессии. Храним только hash токена — сам токен знаем только клиент
CREATE TABLE sessions (
    id          bigserial PRIMARY KEY,
    user_id     bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  bytea NOT NULL UNIQUE,         -- sha256(token)
    issued_at   timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    remember    boolean NOT NULL DEFAULT false,-- remember=true → 30 дней, иначе 8 часов
    ip          inet,
    user_agent  text,
    revoked_at  timestamptz
);
CREATE INDEX idx_sessions_user    ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- ============================================================
-- Загрузки отчётов. file_hash → дедупликация (повторный импорт того же файла отклоняем)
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

-- ============================================================
-- События (звонки/задачи). phone хранится полностью; маску применяет только API
CREATE TABLE calls (
    id           bigserial PRIMARY KEY,
    report_id    bigint NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    event_ts     timestamptz NOT NULL,
    phone        text NOT NULL,
    employee_id  bigint REFERENCES employees(id),
    project      text,
    task         text,
    result       text NOT NULL,                -- Успех | Пропуск оператором | Удален оператором | ...
    reaction_sec integer,
    source       text NOT NULL DEFAULT 'out' CHECK (source IN ('out','missed','manual'))
);
CREATE INDEX idx_calls_report ON calls(report_id);
CREATE INDEX idx_calls_ts     ON calls(event_ts);
CREATE INDEX idx_calls_emp_ts ON calls(employee_id, event_ts);
CREATE INDEX idx_calls_result ON calls(result);

-- ============================================================
-- Почасовая статистика (отчёт hourly)
CREATE TABLE hourly_stats (
    id        bigserial PRIMARY KEY,
    report_id bigint NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    day       date NOT NULL,
    interval  text NOT NULL,                   -- '09:00—10:00'
    total     integer NOT NULL,
    served    integer NOT NULL,
    lost      integer NOT NULL
);
CREATE INDEX idx_hourly_day ON hourly_stats(day);

-- ============================================================
-- Сводка по операторам за день (отчёт ops)
CREATE TABLE ops_daily (
    id           bigserial PRIMARY KEY,
    report_id    bigint NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    employee_id  bigint REFERENCES employees(id),
    day          date NOT NULL,
    sys_sec      integer NOT NULL DEFAULT 0,   -- в системе
    break_sec    integer NOT NULL DEFAULT 0,   -- перерыв
    inbound_sec  integer NOT NULL DEFAULT 0,   -- входящие
    outbound_sec integer NOT NULL DEFAULT 0,   -- исходящие
    talk_sec     integer NOT NULL DEFAULT 0,   -- разговор
    utilization  smallint,                     -- загруженность, %
    out_sec      integer NOT NULL DEFAULT 0    -- вне КЦ
);
CREATE INDEX idx_ops_day ON ops_daily(day);

-- ============================================================
-- Лог смены статусов (отчёт status)
CREATE TABLE status_log (
    id              bigserial PRIMARY KEY,
    report_id       bigint NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    event_ts        timestamptz NOT NULL,
    employee_id     bigint REFERENCES employees(id),
    status          text NOT NULL,
    prev_status_min integer                      -- минут в предыдущем статусе
);
CREATE INDEX idx_status_emp_ts ON status_log(employee_id, event_ts);

-- ============================================================
-- Неизменяемый журнал аудита. Append-only: UPDATE/DELETE запрещаем триггером
CREATE TABLE audit_log (
    id          bigserial PRIMARY KEY,
    ts          timestamptz NOT NULL DEFAULT now(),
    actor_id    bigint REFERENCES users(id),
    action      text NOT NULL,                 -- login_ok, login_fail, mask_off, user_create, ...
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

-- ============================================================
-- Эпизоды детектора (результат пересчёта правил; пересчёт = перезапись за период)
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

-- ============================================================
-- Настройки детектора (одна строка; каждое изменение фиксируем в audit_log)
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

-- ============================================================
-- Импорт как задание: статусы, отчёт об ошибках по строкам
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

-- ============================================================
-- Сохранённые виды фильтров (персональные)
CREATE TABLE saved_views (
    id         bigserial PRIMARY KEY,
    user_id    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       text NOT NULL,
    filter     jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, name)
);
