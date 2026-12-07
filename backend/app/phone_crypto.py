"""Шифрование номеров телефонов при хранении (этап 8.7).

Ключ живёт только в приложении (PHONE_ENC_KEY в .env), в БД номера
непрозрачны:

- phone_enc   — AES-256-GCM, формат 'v1:<nonce b64>:<ciphertext b64>';
- phone_hash  — HMAC-SHA256 от одних цифр номера (точный поиск /calls?phone=);
- phone_last4 — последние 4 цифры открыто (общий поиск q; это ровно то,
  что маска и так показывает каждому пользователю).

PHONE_ENC_KEY — base64-ключ(и) по 32 байта через запятую. Шифрование —
первым ключом, расшифровка — перебором всех (ротация: добавить новый ключ
в начало списка, перезашифровать миграцией). Генерация ключа:
    openssl rand -base64 32

Fail-closed: без валидного ключа ensure_ready() бросает исключение —
приложение не стартует, миграция 0004 прерывается до удаления открытой
колонки phone. Потеря ключа = потеря номеров: PHONE_ENC_KEY хранить
вместе с бэкапами БД.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

AAD = b"oktell-pulse-phone-v1"
ENC_PREFIX = "v1"
HASH_DOMAIN = b"phone-hash-v1:"

_warnings_left = 5  # лимит предупреждений о сбое расшифровки в лог


class PhoneCryptoError(RuntimeError):
    """Ключ не задан/невалиден или данные не расшифровываются."""


def _load_keys() -> list[bytes]:
    raw = os.getenv("PHONE_ENC_KEY", "").strip()
    if not raw:
        raise PhoneCryptoError(
            "PHONE_ENC_KEY не задан — шифрование номеров (8.7) не может работать. "
            "Сгенерируйте ключ: openssl rand -base64 32 и добавьте в .env")
    keys: list[bytes] = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            key = base64.b64decode(part, validate=True)
        except Exception as e:
            raise PhoneCryptoError(f"PHONE_ENC_KEY: ключ не base64: {e}") from e
        if len(key) != 32:
            raise PhoneCryptoError(
                f"PHONE_ENC_KEY: ключ должен быть 32 байта (base64), получено {len(key)}")
        keys.append(key)
    if not keys:
        raise PhoneCryptoError("PHONE_ENC_KEY задан, но не содержит ни одного ключа")
    return keys


_cached_keys: list[bytes] | None = None


def keys() -> list[bytes]:
    global _cached_keys
    if _cached_keys is None:
        _cached_keys = _load_keys()
    return _cached_keys


def ensure_ready() -> None:
    """Fail-closed проверка ключа: вызывается на старте приложения и в миграции 0004."""
    keys()


def digits_only(phone: str) -> str:
    return "".join(ch for ch in (phone or "") if ch.isdigit())


def encrypt(phone: str) -> str:
    """AES-256-GCM: случайный nonce на каждую запись, формат v1:nonce:ct."""
    nonce = os.urandom(12)
    ct = AESGCM(keys()[0]).encrypt(nonce, (phone or "").encode("utf-8"), AAD)
    return (ENC_PREFIX + ":"
            + base64.b64encode(nonce).decode("ascii") + ":"
            + base64.b64encode(ct).decode("ascii"))


def decrypt(enc: str) -> str:
    """Расшифровка перебором ключей (ротация). Сбой — PhoneCryptoError."""
    if not enc:
        return ""
    parts = enc.split(":")
    if len(parts) != 3 or parts[0] != ENC_PREFIX:
        raise PhoneCryptoError("phone_enc: неверный формат шифротекста")
    try:
        nonce = base64.b64decode(parts[1])
        ct = base64.b64decode(parts[2])
    except Exception as e:
        raise PhoneCryptoError(f"phone_enc: некорректный base64: {e}") from e
    if not (8 <= len(nonce) <= 128):
        raise PhoneCryptoError("phone_enc: неверная длина nonce")
    last: Exception | None = None
    for key in keys():
        try:
            return AESGCM(key).decrypt(nonce, ct, AAD).decode("utf-8")
        except (InvalidTag, ValueError, OSError) as e:
            # InvalidTag — не тот ключ; ValueError/OSError — повреждённый
            # шифротекст (короткий ct и т.п.): трактуем одинаково.
            last = e
    raise PhoneCryptoError(
        "phone_enc: не расшифровано ни одним ключом PHONE_ENC_KEY "
        "(ключ сменили без перезашифровки?)") from last


def decrypt_safe(enc: str) -> str:
    """Расшифровка для отдачи клиентам: сбой → пустая строка (маска «—»),
    предупреждение в лог — не более 5 раз за жизнь процесса."""
    global _warnings_left
    try:
        return decrypt(enc)
    except PhoneCryptoError as e:
        if _warnings_left > 0:
            _warnings_left -= 1
            print(f"ВНИМАНИЕ: phone_crypto.decrypt_safe: {e}")
        return ""


def hash_digits(digits: str) -> bytes:
    """HMAC-SHA256 от одних цифр первым ключом (точный поиск по номеру)."""
    return hmac.new(keys()[0], HASH_DOMAIN + digits.encode("ascii"),
                    hashlib.sha256).digest()


def last4_digits(digits: str) -> str | None:
    return digits[-4:] if len(digits) >= 4 else None
