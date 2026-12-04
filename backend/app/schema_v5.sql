-- Миграция: ручные записи реестра (§8.2).
-- 1) report_id допускает NULL: ручные записи не привязаны к загруженному отчёту.
--    Идемпотентно: повторный DROP NOT NULL безопасен.
ALTER TABLE calls ALTER COLUMN report_id DROP NOT NULL;

-- Внимание: ON DELETE CASCADE у calls.report_id теперь не удаляет ручные записи
-- вместе с отчётом — это ожидаемо, но включите их в retention-очистку (этап 6).
-- source 'manual' уже разрешён CHECK-ограничением в schema.sql.
