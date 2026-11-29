-- Этап 5: материализация эпизодов детектора.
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
