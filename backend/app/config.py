"""Конфигурация приложения — только из переменных окружения (.env / docker-compose)."""
import os
from zoneinfo import ZoneInfo


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


# Единый источник часового пояса проекта: TZ_NAME — строка для SQL-параметров
# (AT TIME ZONE $1), TZ — объект ZoneInfo для Python. Переопределяется через .env.
TZ_NAME = os.getenv("TZ", "Europe/Moscow")
TZ = ZoneInfo(TZ_NAME)


# Поддерживаем и postgresql:// и postgresql+asyncpg:// — приводим к виду для asyncpg
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://oktell_pulse:change-me@host.docker.internal:5432/oktell_pulse",
)
PG_DSN = DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://", 1)

# Пароль первого администратора; учётка admin создаётся при первом старте,
# если таблица users пуста. Если не задан — первый админ не создаётся.
FIRST_ADMIN_PASSWORD = os.getenv("FIRST_ADMIN_PASSWORD", "")

SESSION_TTL_HOURS = _int("SESSION_TTL_HOURS", 8)
SESSION_TTL_REMEMBER_DAYS = _int("SESSION_TTL_REMEMBER_DAYS", 30)
MAX_UPLOAD_MB = _int("MAX_UPLOAD_MB", 50)
RETENTION_DAYS = _int("RETENTION_DAYS", 365)

COOKIE_NAME = "pulse_session"
