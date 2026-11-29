-- Миграция: связь users ↔ employees через ФИО
-- Идемпотентная: можно запускать многократно

BEGIN;

-- 1. Функция нормализации ФИО (lower + trim + collapse spaces + ё→е)
CREATE OR REPLACE FUNCTION normalize_name(text) RETURNS text AS $$
  SELECT lower(trim(regexp_replace(
    replace(replace(replace($1, 'Ё', 'Е'), 'ё', 'е'), '  ', ' '),
    '\s+', ' ', 'g'
  )));
$$ LANGUAGE sql IMMUTABLE;

-- 2. Таблица сотрудников (если ещё нет)
CREATE TABLE IF NOT EXISTS employees (
  id bigserial PRIMARY KEY,
  full_name text NOT NULL,
  normalized text NOT NULL UNIQUE,
  excluded boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Индексы для быстрого поиска
CREATE INDEX IF NOT EXISTS idx_employees_normalized ON employees(normalized);

-- 4. Колонка employee_id в users (если ещё нет)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns 
                 WHERE table_name='users' AND column_name='employee_id') THEN
    ALTER TABLE users ADD COLUMN employee_id bigint REFERENCES employees(id);
  END IF;
END $$;

-- 5. Уникальность: один сотрудник = одна учётка (но разрешаем учётки без привязки)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes 
                 WHERE indexname='idx_users_employee_id_unique') THEN
    CREATE UNIQUE INDEX idx_users_employee_id_unique 
    ON users(employee_id) WHERE employee_id IS NOT NULL;
  END IF;
END $$;

-- 6. Индекс для быстрого поиска по ФИО
CREATE INDEX IF NOT EXISTS idx_users_normalized 
ON users(normalize_name(full_name));

-- 7. Автопривязка существующих учёток по ФИО
UPDATE users u
SET employee_id = e.id
FROM employees e
WHERE u.employee_id IS NULL
  AND normalize_name(u.full_name) = e.normalized;

-- 8. Триггер для автозаполнения employee_id при создании/обновлении учётки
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

COMMIT;
