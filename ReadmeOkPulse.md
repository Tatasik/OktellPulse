# Oktell Pulse — серверная версия. Точка входа для новой сессии

Это снимок проекта и самодостаточная точка входа для новой сессии.
Читается вместо длинного чата. Читаем §11 «Быстрый старт», потом §8 «Хвосты».

Репозиторий: https://github.com/Tatasik/OktellPulse
Сервер: `/opt/OktellPulse/OktellPulse`, Docker-контейнер `oktell-pulse`
(service в compose — `app`), порт `8090`.
Контрольная точка: коммит `<SHA>`, тег `working-stage3-b2` (см. §12).
Версия интерфейса: **v1.3** (в сайдбаре).

## 0. Статус одной строкой

| Этап | Что | Статус |
|---|---|---|
| 2 | Серверная авторизация (FastAPI + Argon2id + cookie-сессии + RBAC) | ✅ Готово |
| 2.5 | Привязка учётка ↔ сотрудник по нормализованному ФИО | ✅ Готово |
| 3 | Серверные данные + импорт CSV в PostgreSQL | ✅ Готово |
| 4 | Маскирование на сервере + окно раскрытия номеров на 5 минут (грант на сервере), серверный экспорт | ✅ Готово (8.4b) |
| 5 (B1) | Детектор аномалий на сервере (правила, пересчёт, эпизоды в БД) | ✅ Готово |
| 5 (B2) | Фронтенд-детектор на серверных API | ✅ Готово |
| 8.2 | Автопересчёт детектора после импорта / CRUD | ✅ Реализовано |
| 8.3 | Удаление демо-наследия (сиды, клиентский `detect()`, `MANAGERS`) | ✅ Реализовано |
| 6 | Эксплуатация (тесты / CI / backup / мониторинг) | ⬜ Не начинали |

**Главные открытые хвосты: 8.5 (эксплуатация) и шифрование номеров на сервере — план в §8.7.**
Демо-контура в коде больше нет: `localStorage` хранит только настройки интерфейса, все данные и эпизоды приходят с сервера.

**2026-12-05, PR [#1](https://github.com/Tatasik/OktellPulse/pull/1) смержен в main:** предпродовые исправления.
schema_v5 — `calls.report_id` допускает NULL (ручные записи реестра работают), телефон обязателен при ручном создании (400 без него);
мутации реестра (create/update/delete/bulk-delete) обёрнуты в транзакции вместе с пересчётом детектора и аудитом;
`patch_user` явно переносит `employee_id` при смене ФИО (триггер срабатывал только при NULL — оператор мог остаться привязан к чужому сотруднику);
предпроверка логина в `create_user` с честными текстами 409; очистка истекших блокировок брутфорса в auth.
Звонки с неопределённым номером («Unknown» в CSV) импортируются как обычный текст: в маскированном режиме отображаются как «—», в полном — как исходный текст.

⚠️ Рефакторинг 8.2/8.3 выполнялся AI-агентом массовыми правками и уже породил одну тихую регрессию (см. §10.1).
Полный смоук-тест по ролям (§7.1) после него **ещё не проведён** — это первое, что стоит сделать.

## 1. Что это за проект

Веб-приложение для анализа отчётов колл-центра Oktell: импорт 5 типов CSV, дашборды, детектор диверсий
(массовые сбросы/удаления задач), ролевая модель (админ / руководитель / оператор), маскировка номеров клиентов с аудитом.

Изначально был single-file HTML-прототип на `localStorage` (см. `PROD_AUDIT.md`).
Сейчас доверенные операции и данные перенесены на сервер.

Отдельно лежит `Oktell_Pulse_план_перехода_в_продакшен.docx` — исходный план на согласование.
**Фактическая реализация местами отличается от него** (осознанно): cookie-сессии вместо JWT+refresh,
один контейнер вместо трёх с Nginx, PostgreSQL 19 на хосте вместо PG16 в контейнере, порт 8090 вместо 80.
Ориентируйтесь на этот файл, а не на docx.

## 2. Топология запуска

БД: **PostgreSQL 19 на хосте** (не в контейнере). Контейнер ходит через `host.docker.internal:5432`.
В `docker-compose.yml` есть опциональный профиль `bundled-db` (своя PG в контейнере) — для переноса на другой сервер.

Приложение: один контейнер `oktell-pulse` (service `app`), FastAPI + uvicorn, раздаёт и API, и статику.
Порт: `8090` наружу.

```bash
cd /opt/OktellPulse/OktellPulse
docker compose up -d --build
docker compose logs --tail=30 app          # ВАЖНО: service = app, не oktell-pulse
curl -s http://127.0.0.1:8090/healthz      # → {"status":"ok"}
```

`.env` (в git НЕ попадает): `PG_PASSWORD`, `FIRST_ADMIN_PASSWORD`, `TZ=Europe/Moscow`.
Первый админ создаётся при первом старте, если `users` пуста: логин `admin`, пароль из `FIRST_ADMIN_PASSWORD`.

## 3. Структура файлов

```
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI, CSRF-мидлварь, security-заголовки, /healthz, mount static
│   │   ├── config.py          # DATABASE_URL, FIRST_ADMIN_PASSWORD, SESSION_TTL_*, MAX_UPLOAD_MB, COOKIE_NAME
│   │   ├── db.py              # пул, _init_schema (schema.sql 1 раз), _apply_migrations (schema_v*.sql КАЖДЫЙ старт), _ensure_first_admin, audit()
│   │   ├── security.py        # Argon2id: hash_password / verify_password
│   │   ├── deps.py            # get_current_user (cookie→sha256→sessions), require_user, require_roles
│   │   ├── csv_import.py      # парсер 5 типов отчётов (кавычки/переносы, UTF-8/CP1251, ошибки по строкам)
│   │   ├── detector.py        # правила burst/rapid/chain/purge, load_settings, detect_groups, recompute
│   │   ├── schema.sql         # базовая схема (применяется 1 раз)
│   │   ├── schema_v2.sql      # normalize_name(), employees, users.employee_id, триггер автопривязки
│   │   ├── schema_v3.sql      # индексы под фильтры + развязка FK для удаления учётки
│   │   ├── schema_v4.sql      # episodes: call_ids/extra/src_out/src_mis + unique(rule,employee,day)
│   │   └── routers/
│   │       ├── auth.py        # login/logout/me/password, антибрутфорс 5/30с
│   │       ├── users.py       # CRUD пользователей (только admin), сброс пароля, /audit
│   │       ├── employees.py   # sync (upsert по ФИО), список с привязкой учётки, PATCH excluded
│   │       ├── reports.py     # импорт CSV (+recompute), список/удаление (+recompute), /data/summary, /import-jobs
│   │       ├── data.py        # bounds, snapshot (/api/v1/data), CRUD /calls (+recompute), bulk-delete, RBAC оператора
│   │       └── detector.py    # settings GET/PUT, recompute, episodes, episodes/{id}
│   ├── static/
│   │   ├── index.html         # оболочка + подключение js в СТРОГОМ порядке (см. §6)
│   │   ├── app.css
│   │   └── js/  core.js → charts.js → auth.js → pages.js → admin.js → io.js → data.js
│   ├── Dockerfile
│   └── requirements.txt       # fastapi, uvicorn[standard], asyncpg, argon2-cffi, python-multipart
├── docker-compose.yml
├── .env / .env.example
├── docs/ (DEPLOY.md, schema.sql)
├── PROD_AUDIT.md              # исходный аудит прототипа + план этапов
├── README.md                  # ⚠️ УСТАРЕЛ (описывает старый демо-контур) — заменить этим файлом
└── ReadmeOkPulse.md           # ← этот файл
```

## 4. Схема БД (кратко)

- **employees** — справочник: `full_name`, `normalized` (UNIQUE, `lower+btrim`, ё→е делает `normalize_name()`), `excluded`.
- **users** — `login` UNIQUE, `password_hash` (Argon2id), `role` (admin|manager|operator), `active`, `employee_id → employees`.
- **sessions** — `token_hash` UNIQUE (в БД только SHA-256 токена), `expires_at`, `remember`, `revoked_at`.
- **reports** — `type`, `filename`, `file_hash` UNIQUE (sha256, дедупликация), `period_from/to`, `row_count`, `uploaded_by`.
- **calls** — `report_id` (CASCADE), `event_ts`, `phone` (полный), `employee_id`, `project`, `task`, `result`, `reaction_sec`, `source` (out|missed|manual). UNIQUE-индекс `ux_calls_event_emp_src` (`event_ts, employee_id, source`): дедупликация событий — один оператор не может принять два разных звонка в одну секунду, телефон в ключ не входит.
- **hourly_stats / ops_daily / status_log** — агрегатные отчёты, привязаны к `report_id`. Тоже защищены от дублей: `ux_hourly_day_interval` (day+interval), `ux_ops_emp_day` (оператор+день), `ux_status_emp_ts` (время+оператор).
  **Дедупликация при импорте:** строки идут через временную таблицу и `INSERT … ON CONFLICT DO NOTHING` — пересекающиеся выгрузки (тот же период в другом файле, когда sha256 уже не спасает) и повторы внутри файла пропускаются; число пропущенных дублей возвращается в поле `duplicates` ответа импорта и пишется в журнал импорта. Ручные записи при создании/изменении тоже проверяются (409 при дубликате).
- **audit_log** — append-only (UPDATE/DELETE запрещены триггером `forbid_audit_mutation`). FK на `actor_id` убран в schema_v3.
 _actions_: `login_*`, `logout`, `session_expired`, `user_*`, `access_*`, `pass_*`, `mask_on/off`, `report_import/delete`, `call_create/update/delete/bulk_delete`.
- **episodes** — материализованные эпизоды: `rule`, `severity`, `employee_id`, `day`, `start/end_ts`, счётчики,
  `projects text[]`, `call_ids bigint[]`, `extra jsonb`. UNIQUE(`rule`,`employee_id`,`day`).
- **detector_settings** — одна строка (`id=1`): `window_min, burst, critical, rapid_sec, purge_pct, min_events, exclude_managers, rules jsonb`.
- **import_jobs, saved_views** — служебные (UI подключён частично).

**Критично про время:** группировка по дням везде через `(event_ts AT TIME ZONE 'Europe/Moscow')::date`, не по UTC.
`TZ` берётся из env.

## 5. API — проверенные эндпоинты

Префикс `/api/v1`. Все мутирующие запросы требуют заголовок `x-requested-with: XMLHttpRequest` (CSRF-мидлварь).
Авторизация — cookie `pulse_session`.

- **auth**: `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password`.
  `/auth/me` и `/auth/login` возвращают `employee_id` и `employee_name`.
- **users** (admin): `GET|POST /users`, `PATCH|DELETE /users/{id}`, `POST /users/{id}/password`, `GET /audit?limit=&offset=`.
- **employees** (admin|manager): `POST /employees/sync` (`{names:[...]}`), `GET /employees/`, `PATCH /employees/{id}?excluded=true|false`.
- **reports** (admin|manager): `POST /reports/import` (multipart `file`, опц. `day` для hourly/ops)
  → `{job_id, report, total_rows, skipped, duplicates, errors, warnings, employees, episodes}`;
  `GET /reports`; `DELETE /reports/{id}`; `GET /data/summary`; `GET /import-jobs`.
  **После импорта и удаления отчёта сервер сам пересчитывает эпизоды за его период.**
- **data**: `GET /data/bounds` → `{min,max,tz}`;
  `GET /data?from=&to=&unmask=` → снапшот `{bounds,from,to,tz,truncated,unmasked,unmask_left,calls,hourly,ops,status,reports,employees}`;
  `GET /calls?day=&from=&to=&unmask=&limit=&offset=`;
  `GET /calls?phone=<6+ цифр>` — точное совпадение цифр номера по всей базе, без ограничения по периоду (admin|manager);
  `POST /calls`, `PATCH|DELETE /calls/{id}`, `POST /calls/bulk-delete` — только admin|manager, **каждая мутация запускает синхронный recompute затронутого дня**
  (PATCH при переносе через полночь — обоих дней).
- **unmask** (8.4b): `POST /unmask/start` (admin|manager) — окно раскрытия номеров на 5 минут,
  грант хранится на сервере, аудит `mask_off` (факт + срок, без причины); `POST /unmask/stop` — раньше срока (аудит `mask_on`);
  `GET /unmask/status` → `{active,left}` — восстановление отсчёта после перезагрузки страницы.
- **detector**: `GET /detector/settings`; `PUT /detector/settings` (валидирует, сохраняет, сразу пересчитывает);
  `POST /detector/recompute` (`{date_from?,date_to?}`);
  `GET /detector/episodes?from=&to=&severity=&rule=&limit=&offset=`;
  `GET /detector/episodes/{id}?unmask=` (эпизод + его события).

**Маскирование (8.4b):** по умолчанию номера замаскированы (`*******0600`). Полные — только пока активно окно раскрытия
(`POST /unmask/start`, 5 минут по серверным часам, fail-closed); причина не запрашивается — в `audit_log` пишутся факт и срок.
Это действует для снапшота, реестра, эпизодов детектора и `/export/calls`; `unmask=1` без активного окна возвращает маску.
Для operator сервер отдаёт только его собственные события. `POST /calls/{id}/reveal` удалён — раскрытие точечного
номера заменено копированием кликом по раскрытому номеру.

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
| `burst`, `critical`, `rules`, `exclude_managers` |同名 |

## 6. Фронтенд: как устроен

Файлы подключаются в `index.html` в строгом порядке:
`core → charts → auth → pages → admin → io → data`. Поздние файлы переопределяют функции/обработчики ранних.

- **core.js** — утилиты, иконки, доменные константы (`RES`, `RULES`, `SEV`, `RTYPES`), `emptyState()`,
  `load()` / `save()` (**только настройки интерфейса**), `computeDerived()` (эпизоды берёт из `window.SRV_EPISODES`),
  звук, тосты, drawer, `go()`. **Демо-сидов и клиентского `detect()` больше нет.**
- **charts.js** — SVG-графики без библиотек + `niceMax()`, `emptyMini()`.
- **auth.js** — `apiFetch()` (cookie + CSRF-заголовок), вход/выход, профиль, роли, `SRV` (кеш учёток/журнала).
  `phoneView()` читает `window.SRV_MASKED`, который ставит `data.js`. **Локальный `audit()` удалён — журнал только серверный.**
- **pages.js** — `render()`, `renderShell()`, страницы; блок детектора целиком на серверных API:
  `mapServerEpisode`, `settingsToServer/FromServer`, `loadDetectorData()`, `renderDetectorUI()`,
  `updateDetector()` (**debounce 600 мс** → `PUT /detector/settings` → перечитывание эпизодов),
  `openEpisode()` (async, тянет события эпизода в `e.serverEvents`).
- **admin.js** — админ-панель, учётки, журнал, страница «Сотрудники» (`ensureTeamData` тянет привязку учёток).
  Бейдж «рук.» строится по роли из БД, не по хардкоду.
- **io.js** — CSV-парсер для предпросмотра, экспорт (`csvSafe` с защитой от formula-injection),
  объект `ACT` (делегирование кликов), `CH`/`INP`, старт приложения. Серверные обработчики здесь удалены — они в `data.js`.
- **data.js** — слой серверных данных, загружается последним и переопределяет:
  `save`, `dataBounds`, `applyPreset`, `enterApp`, `handleFiles`, `afterRender`;
  `ACT`: `imp-confirm`, `rec-create/save/del`, `reg-bulk-del`, `rep-del`, `rep-del-yes`, `data-refresh`;
  `CH`: `unmask`, `from`, `to`, `user-excl`.
  Кеш эпизодов: `SRV_EPISODES` + `loadEpisodes(force)` / `srvSetEpisodes()` / `srvInvalidateEpisodes()`
  (инвалидация после импорта, удаления, смены флага сотрудника). `render()` сам догружает эпизоды для всех страниц кроме детектора.
  Снапшот зондирует `['/api/v1/data/snapshot','/api/v1/snapshot','/api/v1/data']` — **рабочий путь `/api/v1/data`**,
  два 404 в консоли при старте — это норма, не баг.

## 7. Что ГОТОВО и проверено вручную

- Вход/выход, сессии, антибрутфорс, смена пароля. ✅
- Управление учётками, журнал доступа (append-only). ✅
- Привязка учётки к сотруднику по ФИО (ё→е, регистр, пробелы); «Выдать доступ» в «Сотрудниках». ✅
- Импорт CSV на сервер (дедупликация по sha256 файла + дедупликация событий по дате/времени и оператору, транзакция, отчёт об ошибках). ✅
- Реестр читает данные с сервера. ✅
- Маскирование на сервере + аудит `mask_off`. ✅
- B1: детектор на сервере (настройки, пересчёт, список эпизодов). ✅
- B2: страница «Детектор» целиком на серверных API — пороги читаются/пишутся на сервер,
  список и разбор эпизода приходят с сервера, Debounce слайдеров работает. ✅
- Навигация после регрессии 8.3 (см. §10.1) — все разделы кликаются. ✅

### 7.1. Смоук-тест после рефакторинга 8.2/8.3 — ПРОВЕСТИ

Массовые AI-правки задели много файлов; проверка по ролям ещё не выполнена целиком.

**admin:** все 7 разделов открываются → импорт CSV (эпизоды пересчитались, счётчик в ответе) →
удаление отчёта → создание/правка/удаление записи в реестре → массовое удаление →
маска вкл/выкл (в журнале `mask_off`/`mask_on`) → админка (учётки + журнал) → слайдеры детектора
(после перезагрузки страницы пороги те же; в инкогнито под тем же аккаунтом — тоже те же).

**manager:** то же, но без админ-панели.

**operator:** только «Мой кабинет», номера всегда замаскированы, в снапшоте только свои события;
попытка `GET /api/v1/calls?unmask=1` не раскрывает номера.

## 8. ХВОСТЫ — что делать дальше (по приоритету)

### 8.1–8.3 — ЗАКРЫТЫ
B2 (фронт-детектор на сервере), автопересчёт после импорта/CRUD, удаление демо-наследия — выполнены.
Подробности в §0 и §6.

### 8.4. Этап 4 — маскирование — ПЕРЕРАБОТАНО В 8.4b (2026-12-06)
Первая реализация (PR feat/8.4-unmask-export: промпт причины, глаз-кнопка «раскрыть номер», `/calls/{id}/reveal`)
оказалась нерабочей — перевёрнутая семантика чекбокса и `navigator.clipboard` недоступен на http. Заменена окном раскрытия:
- `POST /api/v1/unmask/start` (admin|manager) — окно на 5 минут; грант на сервере (`data.py:_unmask_grants`,
  серверные часы, fail-closed), аудит `mask_off` с фактом и сроком.
- `POST /api/v1/unmask/stop` — закрыть раньше срока (аудит `mask_on`); `GET /api/v1/unmask/status` → `{active,left}`.
- Пока окно активно: `/data?unmask=1`, `/calls?unmask=1`, `/detector/episodes/{id}?unmask=1`, `/export/calls?unmask=1`
  отдают полные номера. Без активного окна — всегда маска, даже при `unmask=1`.
- Причины не запрашиваются нигде (номера обезличены маской, staff-доступ и так журналируется).
- Фронт: кнопка «Номера · 5 мин» → «Номера · 04:37» (перечёркнутый глаз, таймер ММ:СС — компактно,
  без подписей «мин/с», строка шапки не разъезжается) в шапке (`ACT['unmask-start']/['unmask-stop']`),
  автоскрытие по истечении, восстановление отсчёта при входе; клик по раскрытому номеру копирует его в буфер
  (`ACT['reg-copy-phone']`, `copyText` с http-fallback в `core.js`).
- Поиск по номеру: Enter в поиске реестра при 6+ цифрах → `GET /calls?phone=` (вся база) — результаты в drawer,
  работает и при включённой маске.
- Удалены: `/calls/{id}/reveal`, промпты причин, `UNMASK_REASON`, `reg-reveal`. Экспорт — без промпта,
  полные номера только в окне (rate limit 60/час сохранён).

### 8.5. Этап 6 — эксплуатация
- Тесты: детектор (4 правила на фиксированных выборках), CSV-парсер (5 форматов), RBAC, маскирование.
- CI (хотя бы линт + тесты на push).
- backup/restore PostgreSQL (`pg_dump` по расписанию, проверяемое восстановление).
- Мониторинг (`/healthz` уже есть), документация развёртывания.
- Ретеншн: 12 мес для событий, 18 мес для журнала (по плану; в коде ещё нет).

### 8.6. Мелочи
- **Шрифты всё ещё с CDN jsdelivr** (`index.html`: Manrope, Unbounded, JetBrains Mono).
  По плану §7.2 нужен self-hosting — иначе интерфейс ломается без интернета.
- Корневой `README.md` устарел — заменить этим файлом.
- `saved_views` и `import_jobs` есть в БД, UI подключён не полностью (виды пока в localStorage).
- Провести смоук-тест §7.1.

### 8.7. Шифрование номеров на сервере — ПЛАН (следующий после 8.4b шаг)
Телефоны сейчас лежат в БД открытым текстом. План: AES-256-GCM на уровне приложения (`cryptography`,
ключ в `.env`, вне базы), колонки `phone_enc` + `phone_last4` (маска без расшифровки) + `phone_hash`
(HMAC для точного поиска — `GET /calls?phone=` продолжает работать), Alembic-миграция с бэкфиллом
существующих строк, затем удаление открытой колонки `phone`.

## 9. Проверочные команды (шпаргалка)

```bash
H='x-requested-with: XMLHttpRequest'; B=http://127.0.0.1:8090/api/v1

# логин (положит сессию в /tmp/pulse.jar)
curl -s -c /tmp/pulse.jar -X POST "$B/auth/login" -H 'Content-Type: application/json' -H "$H" \
  -d '{"login":"admin","password":"ТВОЙ_ПАРОЛЬ"}'; echo

curl -s -b /tmp/pulse.jar -H "$H" "$B/auth/me"; echo
curl -s -b /tmp/pulse.jar -H "$H" "$B/data/bounds"; echo

# детектор
curl -s -b /tmp/pulse.jar -H "$H" "$B/detector/settings"; echo
curl -s -b /tmp/pulse.jar -H "$H" -X POST "$B/detector/recompute" -H 'Content-Type: application/json' -d '{}'; echo
curl -s -b /tmp/pulse.jar -H "$H" "$B/detector/episodes"; echo

# поиск тихой порчи HTML-генераторов после AI-правок (см. §10.1)
grep -n '+""+' backend/static/js/*.js     # должно быть ПУСТО
```

Если приходит `{"detail":"Требуется авторизация"}` — сессия в jar истекла (8 ч), перелогиньтесь.

## 10. Грабли и уроки (НЕ НАСТУПАТЬ ПОВТОРНО)

### 10.1. 🔥 AI-правки съедают закрывающую кавычку атрибута class → кнопки умирают молча

При массовом рефакторинге агент заменил токен `'"'` на пустую строку `""` в HTML-генераторах:

```js
// было (правильно)
'<button class="nav-it'+(cond?' act':'')+'"'+A('nav','data-r="overview"')+'>'
// стало (сломано)
'<button class="nav-it'+(cond?' act':'')+""+A('nav','data-r="overview"')+'>'
```

Браузер получает `<button class="nav-it act data-action="nav" data-r="overview">` и парсит это как
`class="nav-it act data-action="` + мусорный атрибут `nav"`. **Атрибута `data-action` нет** →
делегирование в `io.js` (`closest('[data-action]')`) ничего не находит → кнопки мертвы, **ошибок в консоли нет**.
Кнопка «Войти» и логотип при этом работали (у них класс закрыт внутри литерала) — отсюда обманчивый симптом
«авторизация проходит, а навигация нет».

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
При переписывании блока «детектор» в `pages.js` были потеряны `thrSlider`, `ruleCards`,
`thresholdsPanel`, `periodSummary` → `ReferenceError` при открытии страницы.
**Правило:** заменяя блок, сверяйте список определённых в нём функций до и после.

### 10.3. Прочее (проверено кровью)
- Импорт в `detector.py`: `from .data import BOUNDS_SQL, TZ_NAME, _operator_emp, mask_phone`.
  Рефакторите `data.py` — сохраните эти имена, иначе `ImportError` и контейнер в цикле рестарта.
- Путь снапшота — `/api/v1/data`. Два 404 в консоли при старте — штатное зондирование, не баг.
- Время: группировка только через `AT TIME ZONE 'Europe/Moscow'`; снапшот отдаёт «наивные» локальные
  ISO-строки без суффикса зоны, чтобы браузер не сдвигал часы.
- Порядок js в `index.html` критичен: `data.js` обязан быть последним.
- Имена полей сервера и фронта различаются — см. §5.1. Без маппинга слайдеры молча не сохраняются,
  а `epDesc()` падает без `extra`.
- `drawer.on(...)` не существует — все действия через делегирование `ACT` в `io.js`.
- Service в compose — `app`, не `oktell-pulse`.
- `.env` в git не коммитить.
- Схема БД — Alembic (`backend/migrations`); контейнер применяет `alembic upgrade head` до старта приложения.
- Не объявляйте одну и ту же переменную через `let`/`const` в разных файлах — получите
  `Cannot access 'X' before initialization`.
- После правок статики — **Ctrl+F5** в браузере, иначе проверите старый кешированный JS.

### 10.4. Маска, буфер обмена и строки (8.4 → 8.4b, 2026-12-06)
- Разрыв строки внутри одинарных кавычек = SyntaxError всего файла: в `io.js` (638db95) текст промпта
  перенесли построчно внутри литерала — `io.js` не парсился, страница показывала только фон
  (старт приложения живёт в `io.js`). Лечится `\n` в строке; после правок фронта — `node --check` по всем js.
- `navigator.clipboard` существует только в secure context (https/localhost): на http по IP:8090 он
  undefined — копирование молча не работало, тост при этом обещал «в буфере обмена».
  В `core.js` `copyText` делает fallback через скрытый textarea + `execCommand('copy')`.
- Инвертированная семантика чекбокса: «Маска номеров» рисуется `checked`, когда маска ВКЛ, а обработчик 8.4
  читал `checked` как «снять маску» — тумблер всегда отвечал «Маска включена — номера снова скрыты».
  Заменено кнопкой с таймером, не чекбоксом.
- Дубли объявлений при патчах: в `core.js` оказалось два `copyText` (уже существующий + добавленный) —
  `Identifier has already been declared` и весь файл мёртв. Перед добавлением — `grep` по всем js.

## 11. Быстрый старт для новой сессии

1. Прочитать §0 (статус) и §8 (хвосты).
2. Прогнать смоук-тест §7.1 — после массового рефакторинга он не выполнен.
3. Начать с **8.5** (тесты, backup, мониторинг) или **8.7** (шифрование номеров — см. план).
4. Затем **8.5** (тесты, backup, мониторинг) и мелочи 8.6 (шрифты локально, корневой README).
5. Проверять командами из §9 и `docker compose logs --tail=30 app`.
6. После каждого значимого этапа — коммит + тег.
7. Перед коммитом фронта — `grep -n '+""+' backend/static/js/*.js` (§10.1).

## 12. Контрольная точка

```
commit <SHA>  (HEAD -> main, tag: working-stage3-b2)
checkpoint: этапы 2/2.5/3 + детектор B1+B2 на сервере,
            автопересчёт после импорта/CRUD, демо-наследие удалено,
            регрессия навигации (кавычки в renderShell) исправлена
```

Предыдущая точка: `c9fc2ef`, тег `working-stage3-b1` (до B2).

Откаты: `git checkout working-stage3-b2` (просмотр), `git reset --hard working-stage3-b2` (жёсткий откат).
