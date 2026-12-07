"""Шифрование номеров телефонов (этап 8.7): phone → phone_enc + phone_hash + phone_last4.

Порядок:
  1. fail-closed проверка PHONE_ENC_KEY (до любых изменений схемы);
  2. добавляются колонки phone_enc / phone_hash / phone_last4;
  3. бэкфилл: существующие значения phone шифруются в Python (AES-256-GCM),
     цифры → HMAC (точный поиск), хвост 4 цифр → phone_last4 (общий поиск q);
  4. контроль: строк без шифротекта быть не должно;
  5. только после этого удаляется открытая колонка phone и ставятся NOT NULL/индексы.

Каждая SQL-команда выполняется отдельно: asyncpg не допускает несколько
команд в одном prepared statement (см. 0002/0003).

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-07

"""
import os
import sys
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# Модуль phone_crypto лежит в backend/app — добавляем backend/ в sys.path,
# чтобы миграция работала независимо от cwd (в контейнере WORKDIR=/srv).
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
from app import phone_crypto  # noqa: E402

revision: str = "0004"
down_revision: Union[str, None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PRE = [
    "ALTER TABLE calls ADD COLUMN IF NOT EXISTS phone_enc text",
    "ALTER TABLE calls ADD COLUMN IF NOT EXISTS phone_hash bytea",
    "ALTER TABLE calls ADD COLUMN IF NOT EXISTS phone_last4 text",
]

POST = [
    "ALTER TABLE calls ALTER COLUMN phone_enc SET NOT NULL",
    "ALTER TABLE calls ALTER COLUMN phone_hash SET NOT NULL",
    "CREATE INDEX IF NOT EXISTS idx_calls_phone_hash ON calls(phone_hash)",
    "CREATE INDEX IF NOT EXISTS idx_calls_phone_last4 ON calls(phone_last4)",
    "ALTER TABLE calls DROP COLUMN phone",
]


def _backfill_upgrade(bind) -> None:
    """Шифруем существующие номера. Значение phone сохраняется внутри
    шифротекста как есть (с форматированием), хеш — по одним цифрам."""
    rows = bind.exec_driver_sql(
        "SELECT id, phone FROM calls WHERE phone_enc IS NULL").fetchall()
    params = []
    for r in rows:
        phone = r.phone or ""
        digits = phone_crypto.digits_only(phone)
        params.append({
            "id": r.id,
            "enc": phone_crypto.encrypt(phone),
            "h": phone_crypto.hash_digits(digits),
            "t4": phone_crypto.last4_digits(digits),
        })
    if params:
        bind.execute(
            sa.text("UPDATE calls SET phone_enc=:enc, phone_hash=:h, phone_last4=:t4 "
                    "WHERE id=:id"),
            params)


def _backfill_downgrade(bind) -> None:
    """Обратный бэкфилл: расшифровка в открытую колонку phone."""
    rows = bind.exec_driver_sql(
        "SELECT id, phone_enc FROM calls WHERE phone IS NULL").fetchall()
    params = [{"id": r.id, "phone": phone_crypto.decrypt_safe(r.phone_enc)}
              for r in rows]
    if params:
        bind.execute(sa.text("UPDATE calls SET phone=:phone WHERE id=:id"), params)


def upgrade() -> None:
    phone_crypto.ensure_ready()  # без ключа открытые данные не трогаем
    bind = op.get_bind()
    for stmt in PRE:
        bind.exec_driver_sql(stmt)
    _backfill_upgrade(bind)
    left = bind.exec_driver_sql(
        "SELECT count(*) FROM calls WHERE phone_enc IS NULL").scalar()
    if left:
        raise RuntimeError(f"Миграция 0004: не зашифровано строк: {left} — откат")
    for stmt in POST:
        bind.exec_driver_sql(stmt)


def downgrade() -> None:
    phone_crypto.ensure_ready()
    bind = op.get_bind()
    bind.exec_driver_sql("ALTER TABLE calls ADD COLUMN IF NOT EXISTS phone text")
    _backfill_downgrade(bind)
    bind.exec_driver_sql("ALTER TABLE calls ALTER COLUMN phone SET NOT NULL")
    for stmt in (
        "DROP INDEX IF EXISTS idx_calls_phone_hash",
        "DROP INDEX IF EXISTS idx_calls_phone_last4",
        "ALTER TABLE calls DROP COLUMN phone_enc",
        "ALTER TABLE calls DROP COLUMN phone_hash",
        "ALTER TABLE calls DROP COLUMN phone_last4",
    ):
        bind.exec_driver_sql(stmt)
