-- Oktell Pulse · этап 3: серверные данные и импорт.
-- Идемпотентная миграция: индексы под фильтры + развязка FK для удаления учёток.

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

  -- Отчёт остаётся в базе, если загрузивший его пользователь удалён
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

  -- audit_log — append-only: ON DELETE SET NULL вызвал бы UPDATE строк
  -- и сработал бы запрещающий триггер. Убираем FK, чтобы удаление учётки не падало.
  IF to_regclass('public.audit_log') IS NOT NULL THEN
    ALTER TABLE audit_log DROP CONSTRAINT IF EXISTS audit_log_actor_id_fkey;
  END IF;
END $$;
