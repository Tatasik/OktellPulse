# Oktell Pulse — серверная версия. Точка входа для новой сессии

Это снимок проекта и самодостаточная точка входа для новой сессии.
Читается вместо длинного чата. Читаем §11 «Быстрый старт», потом §8 «Хвосты».

Репозиторий: https://github.com/Tatasik/OktellPulse
Сервер: `/opt/OktellPulse/OktellPulse`, Docker-контейнер `oktell-pulse`
(service в compose — `app`), порт `8090`.
Контрольная точка: коммит `10eec0f` (см. §12).

## 0. Статус одной строкой

| Этап | Что | Статус |
|---|---|---|
| 2 | Серверная авторизация (FastAPI + Argon2id + cookie-сессии + RBAC) | ✅ Готово |
| 2.5 | Привязка учётка ↔ сотрудник по нормализованному ФИО | ✅ Готово |
| 3 | Серверные данные + импорт CSV в PostgreSQL | ✅ Готово |
| 4 | Маскирование номеров на сервере + окно раскрытия 5 мин + аудит `mask_off` | ✅ Полностью готово (8.4b) |
| 5 (B1) | Детектор аномалий на сервере (правила, пересчёт, эпизоды в БД) | ✅ Готово |
| 5 (B2) | Фронтенд-детектор на серверных API (пороги, список, разбор эпизода) | ✅ Полностью готово |
| 8.5 | Дедупликация событий импорта: ключ дата/время + оператор (0002/0003) | ✅ Готово |
| 8.7 | Шифрование номеров в БД: phone_enc (AES-256-GCM) + phone_hash + phone_last4 (0004) | ✅ Готово (a2354a4) |
| 6 | Эксплуатация (тесты/CI/CD/backup/мониторинг) | ⬜ Не начинали |

**Все функциональные этапы 2–5 закрыты.** Осталось только эксплуатационное (этап 6): тесты, CI/CD, backup/restore, мониторинг.

## 1. Что это за проект

Веб-приложение для анализа отчётов колл-центра Oktell: импорт 5 типов CSV, дашборды, детектор диверсий (массовые сбросы/удаления задач), ролевая модель (админ / руководитель / оператор), маскировка номеров клиентов с аудитом.

Изначально был single-file HTML-прототип на `localStorage` (см. `PROD_AUDIT.md` — там полный аудит и план). Сейчас доверенные операции перенесены на сервер.

## 2. Топология запуска

БД: PostgreSQL 19, установлен на хосте (не в контейнере). Контейнер ходит в него через `host.docker.internal:5432`. В `docker-compose.yml` есть опциональный профиль `bundled-db` (своя PG в контейнере) — для переноса на другой сервер.

Приложение: один контейнер `oktell-pulse` (service `app`), FastAPI + uvicorn, раздаёт и API, и статику.
Порт: `8090` наружу.

```bash
cd /opt/OktellPulse/OktellPulse
docker compose up -d --build
docker compose logs --tail=30 app          # ВАЖНО: service = app, не oktell-pulse
curl -s http://127.0.0.1:8090/healthz      # → {"status":"ok"}
```

`.env` (в git НЕ попадает): `PG_PASSWORD`, `FIRST_ADMIN_PASSWORD`, `TZ=Europe/Moscow`, `PHONE_ENC_KEY` (ключ шифрования номеров, 8.7 — генерация и деплой в §8.5).
Первый админ создаётся при первом старте, если таблица `users` пуста: логин `admin`, пароль из `FIRST_ADMIN_PASSWORD`.

## 3. Структура файлов

```
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI, CSRF-мидлварь, security-заголовки, /healthz, mount static
│   │   ├── config.py          # DATABASE_URL, FIRST_ADMIN_PASSWORD, SESSION_TTL_*, MAX_UPLOAD_MB, COOKIE_NAME
│   │   ├── db.py              # пул, _ensure_first_admin, audit(); схема — alembic upgrade head при старте
│   │   ├── security.py        # Argon2id: hash_password / verify_password
│   │   ├── deps.py            # get_current_user (cookie→sha256→sessions), require_user, require_roles
│   │   ├── csv_import.py      # парсер 5 типов отчётов (кавычки/переносы, UTF-8/CP1251, ошибки по строкам)
│   │   ├── detector.py        # правила burst/rapid/chain/purge, load_settings, detect_groups, recompute
│   │   ├── phone_crypto.py    # шифрование номеров (8.7): AES-256-GCM, HMAC, phone_last4, ротация ключей, fail-closed
│   │   ├── alembic.ini + migrations/  # схема через Alembic: 0001_initial (= бывшие schema.sql+v2-v5), 0002/0003 (дедупликация), 0004 (шифрование номеров)
│   │   └── routers/
│   │       ├── auth.py        # login/logout/me/password, антибрутфорс 5/30с
│   │       ├── users.py       # CRUD пользователей (только admin), сброс пароля, /audit
│   │       ├── employees.py   # sync (upsert по ФИО), список с привязкой учётки, PATCH excluded
│   │       ├── reports.py     # импорт CSV (+recompute), список/удаление (+recompute), /data/summary, /import-jobs
│   │       ├── data.py        # bounds, snapshot (/api/v1/data), CRUD /calls (+recompute), bulk-delete, RBAC оператора, окно раскрытия, расшифровка/поиск номеров (8.7)
│   │       ├── detector.py    # settings GET/PUT, recompute, episodes, episodes/{id}
│   │       └── export.py      # GET /export/calls — серверный CSV реестра (аудит export, rate limit 60/час)
│   ├── static/
│   │   ├── index.html         # оболочка + подключение js в СТРОГОМ порядке (см. §6)
│   │   ├── app.css
│   │   ├── fonts.css          # локальные @font-face (с 07b083a)
│   │   ├── fonts/             # 6 woff2: Manrope/Unbounded/JetBrains Mono × latin+cyrillic
│   │   └── js/  core.js → charts.js → auth.js → pages.js → admin.js → io.js → data.js
│   ├── Dockerfile
│   └── requirements.txt       # fastapi, uvicorn[standard], asyncpg, argon2-cffi, python-multipart, cryptography
├── docker-compose.yml
├── .env / .env.example
├── docs/ (DEPLOY.md, schema.sql)
├── PROD_AUDIT.md              # исходный аудит прототипа + план этапов
├── README.md                  # актуален, обновлён вместе с 8.7 (a2354a4)
└── ReadmeOkPulse.md           # ← этот файл
```

## 4. Схема БД (кратко)

- **employees** — справочник: `full_name`, `normalized` (UNIQUE, `lower+btrim`, ё→е делает `normalize_name()`), `excluded`.
- **users** — `login` UNIQUE, `password_hash` (Argon2id), `role` (admin|manager|operator), `active`, `employee_id → employees`.
- **sessions** — `token_hash` UNIQUE (в БД только SHA-256 токена), `expires_at`, `remember`, `revoked_at`.
- **reports** — `type`, `filename`, `file_hash` UNIQUE (sha256, дедупликация), `period_from/to`, `row_count`, `uploaded_by`.
- **calls** — `report_id` (CASCADE), `event_ts`, `phone_enc` (AES-256-GCM, 8.7 — открытого `phone` больше нет), `phone_hash` (HMAC-SHA256 от одних цифр — точный поиск, индекс `idx_calls_phone_hash`), `phone_last4` (последние 4 цифры открыто — общий поиск q, индекс `idx_calls_phone_last4`), `employee_id`, `project`, `task`, `result`, `reaction_sec`, `source` (out|missed|manual). UNIQUE-индекс `ux_calls_event_emp` (`event_ts, employee_id`): дедупликация событий. `source` в ключе НЕ участвует с 0003: Oktell пишет одно и то же событие и в выгрузку «исходящие», и в «пропущенные» — с source в ключе такие пары задваивались. Шифрование — ключ `PHONE_ENC_KEY` в `.env`, в БД номера непрозрачны (§8.5).
- **hourly_stats / ops_daily / status_log** — агрегатные отчёты, привязаны к `report_id`. Тоже защищены от дублей.
- **audit_log** — append-only (UPDATE/DELETE запрещены триггером `forbid_audit_mutation`). FK на `actor_id` убран в schema_v3.
- **episodes** — материализованные эпизоды детектора: `rule`, `severity`, `employee_id`, `day`, `start/end_ts`, счётчики, `projects text[]`, `call_ids bigint[]`, `extra jsonb`. UNIQUE(`rule`,`employee_id`,`day`).
- **detector_settings** — одна строка (`id=1`): `window_min, burst, critical, rapid_sec, purge_pct, min_events, exclude_managers, rules jsonb`.
- **import_jobs, saved_views** — служебные (UI подключён частично).

Критично про время: группировка по дням везде идёт через `(event_ts AT TIME ZONE 'Europe/Moscow')::date`, не по UTC. `TZ` берётся из env (`.env`).

## 5. API — проверенные эндпоинты

Префикс `/api/v1`. Все мутирующие запросы требуют заголовок `x-requested-with: XMLHttpRequest` (CSRF-мидлварь). Авторизация — cookie `pulse_session`.

- **auth**: `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password`.
  `/auth/me` и `/auth/login` возвращают `employee_id` и `employee_name`.
- **users** (admin): `GET|POST /users`, `PATCH|DELETE /users/{id}`, `POST /users/{id}/password`, `GET /audit?limit=&offset=`.
- **employees** (admin|manager): `POST /employees/sync` (body `{names:[...]}`, upsert по нормализованному ФИО + автопривязка существующих учёток), `GET /employees/`, `PATCH /employees/{id}?excluded=true|false`.
- **reports** (admin|manager): `POST /reports/import` (multipart `file`, опц. поле `day` для hourly/ops) → `{job_id, report, total_rows, skipped, duplicates, errors, warnings, employees, episodes}`; `GET /reports`; `DELETE /reports/{id}`; `GET /data/summary`; `GET /import-jobs`.
- **data**: `GET /data/bounds` → `{min,max,tz}`; `GET /data?from=&to=&unmask=` → снапшот `{bounds,from,to,tz,truncated,unmasked,unmask_left,calls,hourly,ops,status,reports,employees}`; `GET /calls?day=&from=&to=&unmask=&limit=&offset=` → `{total,limit,offset,unmasked,items}`; `GET /calls?phone=<6+ цифр>` — точное совпадение цифр номера по всей базе (по `phone_hash`, 8.7; admin|manager); `POST|PATCH|DELETE /calls…`, `POST /calls/bulk-delete`.
- **unmask** (8.4b): `POST /unmask/start` (admin|manager) — окно раскрытия номеров на 5 минут, грант хранится на сервере, аудит `mask_off`; `POST /unmask/stop` — раньше срока (аудит `mask_on`); `GET /unmask/status` → `{active,left}`.
- **detector**: `GET /detector/settings`; `PUT /detector/settings` (валидирует, сохраняет и сразу пересчитывает все эпизоды); `POST /detector/recompute` (body `{date_from?,date_to?}`); `GET /detector/episodes?from=&to=&severity=&rule=&limit=&offset=`; `GET /detector/episodes/{id}?unmask=` (возвращает эпизод + его события).
- **export** (admin|manager): `GET /export/calls?...` — серверный CSV реестра; фильтры как у `/calls` плюс `ids=` (выбранное/события эпизода); полные номера — только в окне раскрытия; каждый экспорт в аудит; 60 экспортов/час.

**Маскирование (8.4b):** по умолчанию номера замаскированы (`*******0600`). Полные — только пока активно окно раскрытия (`POST /unmask/start`, 5 минут по серверным часам, fail-closed); причина не запрашивается — в `audit_log` пишутся факт и срок. Это действует для снапшота, реестра, эпизодов детектора и `/export/calls`; `unmask=1` без активного окна возвращает маску. Для operator сервер отдаёт только его собственные события.

**Поиск по номеру (8.7):** точный — `GET /calls?phone=` по `phone_hash` (полный номер, как и раньше). Общий поиск q: цифровой запрос (только цифры/разделители, ≥4 цифр) ищет по `phone_last4`, т.е. по последним 4 цифрам номера; поиск по середине номера невозможен — полный номер в БД зашифрован. Остальной q — ILIKE по ФИО/проекту/задаче/результату.

### 5.1. Имена полей сервера ≠ имена полей фронта (ВАЖНО)

Это источник тихих багов: часть слайдеров молча не сохранялась, `epDesc()` падал с TypeError.
Маппинг живёт в `pages.js`: `mapServerEpisode()`, `settingsToServer()`, `settingsFromServer()`.

| Сервер (episodes) | Фронт (объект эпизода) |
|---|---|
| `severity` | `sev` |
| `employee` (ФИО строкой) | `emp` |
| `start_ts` / `end_ts` (ISO) | `start` / `end` (ms) |
| `event_count` | `count` |
| `missed_count` | `skip` |
| `deleted_count` | `del` |
| `avg_reaction_sec` | `avg` |
| `src_out` / `src_mis` | `srcOut` / `srcMis` |
| `call_ids` | `ids` |
| `extra` (jsonb: `win`, `share`, `total`) | `extra` — **обязателен**, иначе `epDesc()` падает на burst/purge |

| Сервер (detector_settings) | Фронт (`S.settings`) |
|---|---|
| `window_min` | `window` |
| `rapid_sec` | `rapid` |
| `purge_pct` | `purge` |
| `min_events` | `minAct` |
| `burst`, `critical`, `rules`, `exclude_managers` | те же имена |

## 6. Фронтенд: как устроен

Файлы подключаются в `index.html` в строгом порядке: `core → charts → auth → pages → admin → io → data`. Поздние файлы переопределяют функции/обработчики ранних.

- **core.js** — утилиты, константы, `computeDerived()`, клиентский `detect()` (fallback), звук, тосты, drawer. **Демо-сидов больше нет.**
- **charts.js** — SVG-графики (без библиотек).
- **auth.js** — `apiFetch()` (cookie + CSRF-заголовок), вход/выход, профиль, роли. `phoneView()` читает `window.SRV_MASKED`, который ставит `data.js`. **Локальный `audit()` удалён — журнал только серверный.**
- **pages.js** — `render()`, `renderShell()`, страницы; блок детектора целиком на серверных API: `mapServerEpisode`, `settingsToServer/FromServer`, `loadDetectorData()`, `renderDetectorUI()`, `updateDetector()` (debounce 600 мс → `PUT /detector/settings` → перечитывание эпизодов), `openEpisode()` (async, тянет события эпизода в `e.serverEvents`).
- **admin.js** — админ-панель, учётки, журнал, страница «Сотрудники» (`ensureTeamData` тянет привязку учёток).
- **io.js** — CSV-парсер/импорт, экспорт (`csvSafe` с защитой от formula-injection), объект `ACT` (делегирование кликов), `CH`/`INP`. Серверные обработчики здесь удалены — они в `data.js`.
- **data.js** — слой серверных данных. Загружается последним и переопределяет: `save` (события больше не пишутся в localStorage), `dataBounds`, `applyPreset`, `enterApp` (эпизоды до первого рендера), импорт (`ACT['imp-confirm']` шлёт файл на сервер), CRUD записей. Окно раскрытия номеров: `UNMASK_LEFT` + таймер в шапке, `ACT['unmask-start'/'unmask-stop']`, восстановление при входе через `GET /unmask/status`; экспорт реестра/эпизода — `srvExportCalls()` (fetch+blob, 401 → logout, ошибки тостом); поиск по номеру — Enter при 6+ цифрах → `srvPhoneSearch()`; «Пересчитать» — `ACT['det-recompute']`. Рабочий путь снапшота запоминается в localStorage (`oktell-snapshot-url`) — 404-зонды только при первой загрузке.

**Шрифты локально**: Manrope, Unbounded, JetBrains Mono (woff2) лежат в `backend/static/fonts/`, подключаются через `fonts.css`. Зависимости от внешних CDN нет.

## 7. Что ГОТОВО и проверено вручную

- Вход/выход, сессии, антибрутфорс, смена пароля. ✅
- Управление учётками, журнал доступа (append-only). ✅
- Привязка учётки к сотруднику по ФИО (ё→е, регистр, пробелы); кнопка «Выдать доступ» в «Сотрудниках». ✅
- Импорт CSV на сервер (дедупликация по sha256 файла + дедупликация событий по дате/времени и оператору, транзакция, отчёт об ошибках). ✅
- Реестр читает данные с сервера. ✅
- Маскирование на сервере + окно раскрытия 5 мин + аудит `mask_off`. ✅
- B1: детектор на сервере: настройки, пересчёт, список эпизодов. ✅
- B2: страница «Детектор» целиком на серверных API — пороги читаются/пишутся через `/detector/settings`, список эпизодов из `/detector/episodes`, разбор эпизода из `/detector/episodes/{id}`. ✅
- Реестр: столбец «Реакция» восстановлен; экспорт CSV не уводит со страницы при 401/403/429. ✅ (d42fa10)
- Детектор: разбор эпизода открывается (`epById` сравнивает id как строки), кнопки drawer работают; экспорт эпизода через серверный `/export/calls`. ✅ (d42fa10)
- Форма входа/смены пароля в `<form>` — менеджеры паролей работают. ✅ (d42fa10)
- sync: manager/admin при создании автоматически `excluded=true` (флаг один раз, ручное переопределение сохраняется). ✅
- Perf: один рендер при старте, content-visibility оффскрин-карточек, запоминание пути снапшота. ✅ (2769b2e)
- Шрифты самохостятся; jsdelivr убран из index.html и CSP. ✅ (07b083a)
- Дедупликация событий: ключ (дата/время + оператор) без source; cross-source дубли вычищены миграцией 0003, дублей в базе 0 (проверено на сервере 07.12). ✅ (bf8040f)
- Шифрование номеров (8.7): импорт/ручная запись шифруют, реестр/снапшот/экспорт расшифровывают перед маскированием, точный поиск по номеру работает; юнит-тесты phone_crypto (roundtrip/ротация/fail-closed) и смоук бэкфилла 0004 — локально. Серверный смоук — после деплоя (§8.5). ✅ (a2354a4)

### 7.1. Смоук-тест по ролям — ПРОВЕСТИ

Массовые AI-правки задели много файлов; проверка по ролям ещё не выполнена целиком.

**admin:** все 7 разделов открываются → импорт CSV (эпизоды пересчитались, счётчик в ответе) → удаление отчёта → создание/правка/удаление записи в реестре → массовое удаление → маска вкл/выкл (в журнале `mask_off`/`mask_on`) → админка (учётки + журнал) → слайдеры детектора (после перезагрузки страницы пороги те же; в инкогнито под тем же аккаунтом — тоже те же).

**manager:** то же, но без админ-панели.

**operator:** только «Мой кабинет», номера всегда замаскированы, в снапшоте только свои события; попытка `GET /api/v1/calls?unmask=1` не раскрывает номера.

## 8. ХВОСТЫ — что делать дальше (по приоритету)

### 8.1. Все функциональные этапы ЗАКРЫТЫ

Этапы 2–5 полностью реализованы. Демо-наследие удалено, фронтенд переключён на серверные API.

### 8.2. Этап 6 — эксплуатация

- **Тесты**: детектор (4 правила на фиксированных выборках), CSV-парсер (5 форматов), RBAC, маскирование.
- **CI/CD**: хотя бы линт + тесты на push.
- **backup/restore PostgreSQL**: `pg_dump` по расписанию, проверяемое восстановление.
- **Мониторинг**: `/healthz` уже есть, добавить алерты.
- **Документация развёртывания**: `DEPLOY.md`.

### 8.3. Мелочи

- `saved_views` и `import_jobs` существуют в БД, но UI подключён не полностью.

### 8.4. Отложено

- **Окно «Показать руководителей · 5 мин»** по аналогии с маской номеров (грант на сервере + кнопка с таймером + автопересчёт детектора при открытии/закрытии). Причина отложки: требует синхронной правки сервера и фронта, делаем после стабилизации текущих фиксов.

### 8.5. Шифрование номеров в БД — ГОТОВО (8.7, a2354a4)

Реализовано в 8.7. Ключ — только в приложении, в дампе/бэкапе БД номера непрозрачны:

- `backend/app/phone_crypto.py`: AES-256-GCM (`cryptography`), шифротекст `v1:<nonce b64>:<ct b64>`; `phone_hash` — HMAC-SHA256 от одних цифр (точный поиск `GET /calls?phone=`); `phone_last4` — последние 4 цифры открыто (общий поиск q — то же, что видит маска). Ротация ключей: `PHONE_ENC_KEY` — список через запятую, шифрование первым, расшифровка перебором всех; старые строки остаются на старом ключе, полная перезашифровка — отдельной процедурой при необходимости.
- миграция `0004`: колонки `phone_enc/phone_hash/phone_last4` → бэкфилл шифрованием в Python → контроль «строк без шифротекта — 0» → только потом удаление открытой колонки `phone` + NOT NULL + индексы. Fail-closed: без валидного `PHONE_ENC_KEY` миграция падает ДО удаления открытых данных, приложение не стартует.
- расшифровка — в `data.py`/`export.py` перед маскированием; сбой ключа → маска «—» + предупреждение в лог (не более 5 раз).

**Деплой 8.7 — ключ ДО первого старта нового образа:**

```bash
# 1. ключ в .env (на сервере)
echo "PHONE_ENC_KEY=$(openssl rand -base64 32)" >> /opt/OktellPulse/OktellPulse/.env
# 2. обновление (миграция 0004 применится автоматически)
cd /opt/OktellPulse/OktellPulse && git pull && docker compose up -d --build
```

Проверки после деплоя: `alembic_version` = `0004`; `docker compose logs --tail=30 app` без ошибок; в реестре номера маскируются, точный поиск по номеру работает (команды — §9).

**ВАЖНО: потеря ключа = потеря номеров.** `PHONE_ENC_KEY` хранить вместе с бэкапами БД (бэкапить `.env`).

## 9. Проверочные команды (шпаргалка)

```bash
H='x-requested-with: XMLHttpRequest'; B=http://127.0.0.1:8090/api/v1

# логин (положит сессию в /tmp/pulse.jar)
curl -s -c /tmp/pulse.jar -X POST "$B/auth/login" -H 'Content-Type: application/json' -H "$H" \
  -d '{"login":"admin","password":"ТВОЙ_ПАРОЛЬ"}'; echo

# жизнеспособность
curl -s -b /tmp/pulse.jar -H "$H" "$B/auth/me"; echo
curl -s -b /tmp/pulse.jar -H "$H" "$B/data/bounds"; echo
curl -s -b /tmp/pulse.jar -H "$H" "$B/data/summary"; echo

# 8.7: версия схемы и все номера зашифрованы (незашифрованных должно быть 0)
docker compose exec -T app python - <<'EOF'
import asyncio, os, asyncpg

async def main():
    u = os.environ['DATABASE_URL'].replace('postgresql+asyncpg://', 'postgresql://', 1)
    c = await asyncpg.connect(u)
    print('alembic_version:', await c.fetchval('SELECT version_num FROM alembic_version'))
    print('незашифрованных номеров (должно быть 0):',
          await c.fetchval("SELECT count(*) FROM calls WHERE phone_enc IS NULL OR NOT phone_enc LIKE 'v1:%'"))
    print('всего записей calls:', await c.fetchval('SELECT count(*) FROM calls'))
    await c.close()

asyncio.run(main())
EOF

# детектор
curl -s -b /tmp/pulse.jar -H "$H" "$B/detector/settings"; echo
curl -s -b /tmp/pulse.jar -H "$H" -X POST "$B/detector/recompute" -H 'Content-Type: application/json' -d '{}'; echo
curl -s -b /tmp/pulse.jar -H "$H" "$B/detector/episodes"; echo

# поиск тихой порчи HTML-генераторов после AI-правок (см. §10.1)
grep -n '+""+' backend/static/js/*.js     # должно быть ПУСТО
```

Если приходит `{"detail":"Требуется авторизация"}` — сессия в jar истекла (8 ч), перелогиньтесь первой командой.

## 10. Грабли и уроки (НЕ НАСТУПАТЬ ПОВТОРНО)

### 10.1. 🔥 AI-правки съедают закрывающую кавычку атрибута class → кнопки умирают молча

При массовом рефакторинге агент заменил токен `'"'` на пустую строку `""` в HTML-генераторах:

```js
// было (правильно)
'<button class="nav-it'+(cond?' act':'')+'"'+A('nav','data-r="overview"')+'>'
// стало (сломано)
'<button class="nav-it'+(cond?' act':'')+""+A('nav','data-r="overview"')+'>'
```

Браузер получает `<button class="nav-it act data-action="nav" data-r="overview">` и парсит это как `class="nav-it act data-action="` + мусорный атрибут `nav"`. **Атрибута `data-action` нет** → делегирование в `io.js` (`closest('[data-action]')`) ничего не находит → кнопки мертвы, **ошибок в консоли нет**. Кнопка «Войти» и логотип при этом работали (у них класс закрыт внутри литерала) — отсюда обманчивый симптом «авторизация проходит, а навигация нет».

**Проверка после любых массовых правок фронта:**
```bash
grep -n '+""+' backend/static/js/*.js       # пусто = хорошо
```
Плюс инспекция кнопки в DevTools → Elements: `data-action` должен быть **отдельным атрибутом**.

Быстрый ремонт:
```python
s = s.replace('+""+A(', "+'\"'+A(")
s = s.replace("+\"\"+' style=", "+'\" style=")
s = s.replace("+\"\"+'\"", "+'\"")
```

### 10.2. Замена блока целиком = потеря вспомогательных функций
При переписывании блока «детектор» в `pages.js` были потеряны `thrSlider`, `ruleCards`, `thresholdsPanel`, `periodSummary` → `ReferenceError` при открытии страницы.
**Правило:** заменяя блок, сверяйте список определённых в нём функций до и после.

### 10.3. Прочее (проверено кровью)
- Импорт в `detector.py`: `from .data import BOUNDS_SQL, TZ_NAME, _operator_emp, mask_phone`. Рефакторите `data.py` — сохраните эти имена, иначе `ImportError` и контейнер в цикле рестарта.
- Путь снапшота — `/api/v1/data`. Два 404 в консоли при старте — штатное зондирование, не баг.
- Время: группировка только через `AT TIME ZONE 'Europe/Moscow'`; снапшот отдаёт «наивные» локальные ISO-строки без суффикса зоны, чтобы браузер не сдвигал часы.
- Порядок js в `index.html` критичен: `data.js` обязан быть последним.
- Имена полей сервера и фронта различаются — см. §5.1. Без маппинга слайдеры молча не сохраняются, а `epDesc()` падает без `extra`.
- `drawer.on(...)` не существует — все действия через делегирование `ACT` в `io.js`.
- Service в compose — `app`, не `oktell-pulse`.
- `.env` в git не коммитить.
- Схема БД — Alembic (`backend/migrations`); контейнер применяет `alembic upgrade head` до старта приложения.
- Не объявляйте одну и ту же переменную через `let`/`const` в разных файлах — получите `Cannot access 'X' before initialization`.
- После правок статики — **Ctrl+F5** в браузере, иначе проверите старый кешированный JS.
- Дедупликация: ключ события — дата/время + оператор, БЕЗ source. Oktell пишет одно и то же физическое событие и в выгрузку «исходящие», и в «пропущенные» (у пар различается только «Реакция»: время реакции ≠ время ожидания в очереди) — с source в ключе (0002) такие пары задваивались в «Событиях эпизода». Исправлено миграцией 0003 (bf8040f). Не возвращайте source в ключ.
- Шрифты локально: после коммита `07b083a` шрифты лежат в `backend/static/fonts/`, подключаются через `fonts.css`. Если кто-то вернёт CDN-ссылку в `index.html` — CSP заблокирует (в `main.py` убран `cdn.jsdelivr.net` из `style-src` и `font-src`).
- Шифрование 8.7: НЕ теряйте `PHONE_ENC_KEY` — без него номера не расшифровываются (fail-closed) и это потеря данных. Ключи — base64 по 32 байта через запятую, новый ПЕРВЫМ (шифрование первым, расшифровка перебором).
- В `data.py` не переименовывать `BOUNDS_SQL`, `TZ_NAME`, `_operator_emp`, `mask_phone` (импортирует `routers/detector.py`) и `_q_condition`, `_dec`, `_phone`, `_bounds`, `_naive`, `_parse_day`, `_range`, `_full_unmask`, `SORT_MAP` (импортирует `export.py`) — иначе ImportError и контейнер в цикле рестарта.
- Миграция, удаляющая колонку, требует ревизии ВСЕХ читателей таблицы, а не только
  «основных» роутеров. В a2354a4 (8.7) обновили data.py/export.py/reports.py, но
  пропустили routers/detector.py: get_episode делал SELECT ... phone ... FROM calls —
  детали эпизода падали с 500, при этом список эпизодов работал (он к calls не ходит),
  поэтому регрессия не была видна на первом экране. Исправлено 10eec0f.
  Правило: перед DROP COLUMN — `rg '\bphone\b' backend/app` (и аналоги для любой
  колонки); список найденных файлов = контракт правки. После миграции прогнать каждый
  эндпоинт, читающий таблицу, а не только тот, что первым открыт в UI.
- Общий поиск q по цифрам — только по последним 4 цифрам (`phone_last4`); поиск по середине номера невозможен, полный номер — параметр `phone` (точное совпадение). Ожидаемо для пользователей, объяснить при вопросах.

### 10.4. Маска, буфер обмена и строки (8.4 → 8.4b, 2026-12-06)
- Разрыв строки внутри одинарных кавычек = SyntaxError всего файла: в `io.js` (638db95) текст промпта перенесли построчно внутри литерала — `io.js` не парсился, страница показывала только фон (старт приложения живёт в `io.js`). Лечится `\n` в строке; после правок фронта — `node --check` по всем js.
- `navigator.clipboard` существует только в secure context (https/localhost): на http по IP:8090 он undefined — копирование молча не работало, тост при этом обещал «в буфере обмена». В `core.js` `copyText` делает fallback через скрытый textarea + `execCommand('copy')`.
- Инвертированная семантика чекбокса: «Маска номеров» рисуется `checked`, когда маска ВКЛ, а обработчик 8.4 читал `checked` как «снять маску» — тумблер всегда отвечал «Маска включена — номера снова скрыты». Заменено кнопкой с таймером, не чекбоксом.
- Дубли объявлений при патчах: в `core.js` оказалось два `copyText` (уже существующий + добавленный) — `Identifier has already been declared` и весь файл мёртв. Перед добавлением — `grep` по всем js.

### 10.5. Сессия 06.12 (вечер): типы id, молчаливые кнопки и фантомы
- Сервер отдаёт числовые `episodes.id`, `getAttribute('data-id')` — строка; строгое `===` в `epById` даёт «Эпизод не найден» и молчаливый отказ всех кнопок drawer. Сравнение через `String(id)`.
- У каждой кнопки, чей обработчик зовёт `epById`, обязан быть `data-id` (у «В реестр» его не было — молчала).
- `window.location.href` на GET с авторизацией: при 401/403/429 браузер показывает JSON вместо приложения. Экспорт — только fetch + blob + `download()`.
- Инструмент чтения файлов схлопывает экранирование: `pat = "\\D"` выглядел как баг `pat = "D"`. **Правило: перед патчем — grep реальных байт на сервере; assert-якорь в скрипте обязателен.**
- `epDesc()` читать только с защитой на пустой `extra` (падал весь список эпизодов).
- Форма входа в `<form>`: без этого менеджеры паролей браузера не предлагают сохранить логин/пароль. Обёрнуты оба поля в `<form novalidate>`, кнопка «Войти» стала `type="submit"`, обработчик `submit` перехватывает отправку и вызывает `doLogin()`.

## 11. Быстрый старт для новой сессии

1. Прочитать §0 (статус) и §8 (хвосты).
2. Функциональные этапы 2–5 и 8.7 (шифрование номеров) закрыты — осталось только эксплуатационное (этап 6).
3. Если 8.7 ещё не деплоен: `PHONE_ENC_KEY` в `.env` ДО `docker compose up` — см. §8.5.
4. Прогнать смоук-тест §7.1 по трём ролям — после массового рефакторинга он не выполнен.
5. Проверять всё командами из §9 и `docker compose logs --tail=30 app`.
6. После каждого значимого этапа — коммит + тег (как в §12).

## 12. Контрольная точка

```
commit 10eec0f (HEAD -> main)
checkpoint: этапы 2–5 + 8.4b (маскирование, окно раскрытия, серверный экспорт),
            8.5 — дедупликация (0002/0003), 8.6 — шрифты локально + perf,
            8.7 — шифрование номеров (0004: phone_enc/phone_hash/phone_last4,
            ключ PHONE_ENC_KEY в .env, fail-closed) + фикс пропущенного
            routers/detector.py и harden decrypt() против повреждённого шифротекста

Тег: git tag working-stage3-encrypt 10eec0f && git push origin working-stage3-encrypt
Предыдущая точка: bf8040f (tag working-stage3-dedup), до неё 07b083a (working-stage3-complete),
до неё d42fa10 (working-stage3-b2).
Откаты: git checkout working-stage3-encrypt / git reset --hard working-stage3-encrypt
```
