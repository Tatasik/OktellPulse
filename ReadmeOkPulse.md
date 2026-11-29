# Oktell Pulse — серверная версия. Точка входа для новой сессии

> Это снимок проекта и **самодостаточная точка входа для новой сессии**.
> Читается вместо длинного чата. Читаем §11 «Быстрый старт», потом §8 «Хвосты».
>
> Репозиторий: https://github.com/Tatasik/OktellPulse
> Сервер: `/opt/OktellPulse/OktellPulse`, Docker-контейнер `oktell-pulse`
> (service в compose — **`app`**), порт `8090`.
>
> Контрольная точка: коммит `c9fc2ef`, тег `working-stage3-b1`.

---

## 0. Статус одной строкой

| Этап | Что | Статус |
|---|---|---|
| 2 | Серверная авторизация (FastAPI + Argon2id + cookie-сессии + RBAC) | ✅ Готово |
| 2.5 | Привязка учётка ↔ сотрудник по нормализованному ФИО | ✅ Готово |
| 3 | Серверные данные + импорт CSV в PostgreSQL | ✅ Готово |
| 4 | Маскирование номеров на сервере + аудит `mask_off` | ✅ Серверная часть готова |
| 5 | Детектор аномалий на сервере | 🟡 **B1 (backend) готов; B2 (фронт) НЕ переключён** |
| 6 | Эксплуатация (тесты/CI/CD/backup/мониторинг) | ⬜ Не начинали |

**Главный открытый хвост — B2:** фронтенд-детектор всё ещё считает эпизоды в браузере и хранит пороги в `localStorage`. Нужно переключить его на серверные `/api/v1/detector/*`.

---

## 1. Что это за проект

Веб-приложение для анализа отчётов колл-центра Oktell: импорт 5 типов CSV, дашборды, детектор диверсий (массовые сбросы/удаления задач), ролевая модель (админ / руководитель / оператор), маскировка номеров клиентов с аудитом.

Изначально был single-file HTML-прототип на `localStorage` (см. `PROD_AUDIT.md` — там полный аудит и план). Сейчас доверенные операции перенесены на сервер.

---

## 2. Топология запуска

- **БД:** PostgreSQL 19, установлен **на хосте** (не в контейнере). Контейнер ходит в него через `host.docker.internal:5432`. В `docker-compose.yml` есть опциональный профиль `bundled-db` (своя PG в контейнере) — для переноса на другой сервер.
- **Приложение:** один контейнер `oktell-pulse` (service `app`), FastAPI + uvicorn, раздаёт и API, и статику.
- **Порт:** `8090` наружу.

```bash
cd /opt/OktellPulse/OktellPulse
docker compose up -d --build
docker compose logs --tail=30 app          # ВАЖНО: service = app, не oktell-pulse
curl -s http://127.0.0.1:8090/healthz      # → {"status":"ok"}
```

`.env` (в git НЕ попадает): `PG_PASSWORD`, `FIRST_ADMIN_PASSWORD`, `TZ=Europe/Moscow`.
Первый админ создаётся при первом старте, если таблица `users` пуста: логин `admin`, пароль из `FIRST_ADMIN_PASSWORD`.

---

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
│   │       ├── reports.py     # импорт CSV, список/удаление отчётов, /data/summary, /import-jobs
│   │       ├── data.py        # bounds, snapshot (/api/v1/data), CRUD /calls, bulk-delete, RBAC оператора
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
├── README.md                  # ⚠️ УСТАРЕЛ (описывает старый демо-контур) — заменить/дополнить
└── ReadmeOkPulse.md           # ← этот файл
```

---

## 4. Схема БД (кратко)

- **employees** — справочник: `full_name`, `normalized` (UNIQUE, `lower+btrim`, ё→е делает `normalize_name()`), `excluded`.
- **users** — `login` UNIQUE, `password_hash` (Argon2id), `role` (admin|manager|operator), `active`, `employee_id → employees`.
- **sessions** — `token_hash` UNIQUE (в БД только SHA-256 токена), `expires_at`, `remember`, `revoked_at`.
- **reports** — `type`, `filename`, `file_hash` UNIQUE (sha256, дедупликация), `period_from/to`, `row_count`, `uploaded_by`.
- **calls** — `report_id` (CASCADE), `event_ts`, `phone` (полный), `employee_id`, `project`, `task`, `result`, `reaction_sec`, `source` (out|missed|manual).
- **hourly_stats / ops_daily / status_log** — агрегатные отчёты, привязаны к `report_id`.
- **audit_log** — append-only (UPDATE/DELETE запрещены триггером `forbid_audit_mutation`). FK на `actor_id` **убран** в schema_v3 (иначе удаление учётки падало бы из-за триггера).
- **episodes** — материализованные эпизоды детектора: `rule`, `severity`, `employee_id`, `day`, `start/end_ts`, счётчики, `projects text[]`, `call_ids bigint[]`, `extra jsonb`. UNIQUE(`rule`,`employee_id`,`day`).
- **detector_settings** — одна строка (`id=1`): `window_min, burst, critical, rapid_sec, purge_pct, min_events, exclude_managers, rules jsonb`.
- **import_jobs**, **saved_views** — служебные (UI подключён частично).

**Критично про время:** группировка по дням везде идёт через `(event_ts AT TIME ZONE 'Europe/Moscow')::date`, **не по UTC** (иначе события после полуночи по Мск уезжали бы в предыдущий день). `TZ` берётся из env (`.env`).

---

## 5. API — проверенные эндпоинты

Префикс `/api/v1`. Все мутирующие запросы требуют заголовок `x-requested-with: XMLHttpRequest` (CSRF-мидлварь). Авторизация — cookie `pulse_session`.

**auth:** `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password`.
`/auth/me` и `/auth/login` возвращают `employee_id` и `employee_name`.

**users (admin):** `GET|POST /users`, `PATCH|DELETE /users/{id}`, `POST /users/{id}/password`, `GET /audit?limit=&offset=`.

**employees (admin|manager):** `POST /employees/sync` (body `{names:[...]}`, upsert по нормализованному ФИО + автопривязка существующих учёток), `GET /employees/`, `PATCH /employees/{id}?excluded=true|false`.

**reports (admin|manager):** `POST /reports/import` (multipart `file`, опц. поле `day` для hourly/ops) → `{job_id, report, total_rows, skipped, errors, warnings, employees}`; `GET /reports`; `DELETE /reports/{id}`; `GET /data/summary`; `GET /import-jobs`.

**data:** `GET /data/bounds` → `{min,max,tz}`; `GET /data?from=&to=&unmask=` → снапшот `{bounds,from,to,tz,truncated,unmasked,calls,hourly,ops,status,reports,employees}`; `GET /calls?day=&from=&to=&unmask=&limit=&offset=` → `{total,limit,offset,unmasked,items}`; `POST|PATCH|DELETE /calls…`, `POST /calls/bulk-delete`.

**detector:** `GET /detector/settings`; `PUT /detector/settings` (валидирует, сохраняет и **сразу пересчитывает** все эпизоды); `POST /detector/recompute` (body `{date_from?,date_to?}`); `GET /detector/episodes?from=&to=&severity=&rule=&limit=&offset=`; `GET /detector/episodes/{id}?unmask=` (возвращает эпизод + его события).

**Маскирование:** по умолчанию номера замаскированы (`*******0600`). Полные отдаются только при `unmask=1` и только `admin`/`manager`; каждое раскрытие пишется в `audit_log` как `mask_off`. Для `operator` сервер отдаёт только его собственные события (фильтрация по `employee_id` на сервере).

---

## 6. Фронтенд: как устроен

Файлы подключаются в `index.html` **в строгом порядке**: `core → charts → auth → pages → admin → io → data`. Поздние файлы переопределяют функции/обработчики ранних.

- **core.js** — утилиты, константы, демо-сиды, `computeDerived()`, клиентский `detect()`, звук, тосты, drawer.
- **charts.js** — SVG-графики (без библиотек).
- **auth.js** — `apiFetch()` (cookie + CSRF-заголовок), вход/выход, профиль, роли. `phoneView()` читает `window.SRV_MASKED`, который ставит `data.js`.
- **pages.js** — `render()`, `renderShell()`, страницы: обзор/детектор/реестр/импорт/кабинет.
- **admin.js** — админ-панель, учётки, журнал, страница «Сотрудники» (`ensureTeamData` тянет привязку учёток с сервера).
- **io.js** — CSV-парсер/импорт, экспорт (`csvSafe` с защитой от formula-injection), объект `ACT` (делегирование кликов), `CH`/`INP`.
- **data.js** — **слой серверных данных** (этап 3, A3). Загружается последним и переопределяет: `save` (события больше не пишутся в localStorage), `dataBounds`, `applyPreset`, `enterApp`, импорт (`ACT['imp-confirm']` шлёт файл на сервер), CRUD записей, маску и период. Снапшот ищет по кандидатам `['/api/v1/data/snapshot','/api/v1/snapshot','/api/v1/data']` — **рабочий путь `/api/v1/data`**.

---

## 7. Что ГОТОВО и проверено вручную

- Вход/выход, сессии, антибрутфорс, смена пароля. ✅
- Управление учётками, журнал доступа (append-only). ✅
- Привязка учётки к сотруднику по ФИО (ё→е, регистр, пробелы); кнопка «Выдать доступ» в «Сотрудниках». ✅
- Импорт CSV на сервер (дедупликация по sha256, транзакция, отчёт об ошибках). Тестовый `test_missed.csv` → 2 записи в `calls`. ✅
- Реестр читает данные с сервера. ✅
- Маскирование на сервере + аудит `mask_off`. ✅
- **B1:** детектор на сервере: настройки, пересчёт, список эпизодов (на 2 тестовых событиях при порогах по умолчанию эпизодов 0 — корректно). ✅

---

## 8. ХВОСТЫ — что делать дальше (по приоритету)

### 8.1. B2 — переключить фронтенд-детектор на сервер (ГЛАВНЫЙ ХВОСТ)
Сейчас страница «Детектор» считает эпизоды в браузере (`detect()` в core.js) и хранит пороги в `S.settings` (localStorage). Надо:
- **Пороги:** читать `GET /detector/settings`, слайдеры писать через `PUT /detector/settings` (файлы: `pages.js` → `thresholdsPanel`/`thrSlider`/`updateDetector`; `io.js` → `INP['thr']`, `ACT['thr-reset']`).
- **Эпизоды:** список из `GET /detector/episodes`, разбор — из `GET /detector/episodes/{id}` (файлы: `pages.js` → `pageDetector`, `openEpisode`, `epTimeline`, `epEventsTable`).
- После `PUT /detector/settings` сервер уже сам пересчитывает — фронту достаточно перечитать список.

### 8.2. Автопересчёт детектора при изменении данных
Решено: **синхронный пересчёт, без Celery** (объёмы маленькие). Проводка:
- в `reports.py` после успешного импорта вызвать `det.recompute()` за период отчёта;
- в `data.py` после create/patch/delete/bulk-delete записи пересчитать затронутый день.
Функция уже есть: `detector.recompute(c, d0, d1, settings)`.

### 8.3. Убрать демо-наследие
В `core.js` остались демо-сиды (`SEED_MISSED`, `SEED_OUT`, `SEED_HOURLY`, `SEED_OPS`, `SEED_STATUS`, `CH_COMBOS`, `OUT_EMP`, `OUT_TASK`, `buildSeeds()` с демо-паролями) и хардкод `MANAGERS` (используется в `pages.js`/`admin.js` для чипа «лидер» и дефолтных ролей). Роли теперь должны браться из серверной привязки учётка↔сотрудник. Клиентский `detect()` можно оставить как fallback, но источник истины — сервер.

### 8.4. Этап 4 — ужесточение маскирования
Серверная маска готова. Осталось: отдельный эндпоинт раскрытия **конкретного** номера с причиной и аудитом; серверная генерация CSV-экспорта с проверкой прав (сейчас экспорт собирает клиент из уже полученных данных).

### 8.5. Этап 6 — эксплуатация
Тесты (детектор, CSV-парсер, RBAC, маскирование), CI/CD, backup/restore PostgreSQL, мониторинг (`/healthz` уже есть), документация развёртывания.

### 8.6. Мелочь
- Корневой `README.md` устарел — заменить на этот документ или обновить.
- `saved_views` и `import_jobs` существуют в БД, но UI подключён не полностью.

---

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

# детектор
curl -s -b /tmp/pulse.jar -H "$H" "$B/detector/settings"; echo
curl -s -b /tmp/pulse.jar -H "$H" -X POST "$B/detector/recompute" -H 'Content-Type: application/json' -d '{}'; echo
curl -s -b /tmp/pulse.jar -H "$H" "$B/detector/episodes"; echo
```

Если приходит `{"detail":"Требуется авторизация"}` — сессия в jar истекла (8 ч), перелогиньтесь первой командой.

---

## 10. Грабли и уроки этой сессии (НЕ НАСТУПАТЬ ПОВТОРНО)

1. **Импорт в `detector.py`:** `from .data import BOUNDS_SQL, TZ_NAME, _operator_emp, mask_phone`. Если рефакторите `data.py` — сохраните эти имена, иначе приложение не стартует (был `ImportError`, контейнер в цикле рестарта).
2. **Путь снапшота — `/api/v1/data`**, не `/api/v1/data/snapshot`. Фронтенд зондирует три кандидата и останавливается на рабочем.
3. **Время:** группировка по дням только через `AT TIME ZONE 'Europe/Moscow'`; снапшот отдаёт «наивные» локальные ISO-строки без суффикса зоны, чтобы браузер не сдвигал часы.
4. **Порядок js-файлов** в `index.html` критичен: `data.js` обязан быть последним (он переопределяет ранние функции). Не менять порядок.
5. **`drawer.on(...)` не существует** — это была ошибка черновика. Все действия идут через делегирование `ACT` в `io.js`.
6. **Service в compose — `app`**, а не `oktell-pulse` (`docker compose logs app`).
7. **`.env` в git не коммитить** (в `.gitignore` уже есть).
8. Миграции `schema_v*.sql` идемпотентны и применяются при каждом старте — новые миграции просто добавляйте следующим номером, `db.py` подхватит.
9. **В JS-файлах** не использовать `let X` и `const X` для одной и той же переменной в разных местах — при перезаписи блока получите `Cannot access 'X' before initialization`.

---

## 11. Быстрый старт для новой сессии

1. Прочитать §0 (статус) и §8 (хвосты).
2. Начать с **8.1 (B2)** — переключение фронтенд-детектора на сервер.
3. Затем **8.2** — автопересчёт после импорта/изменений.
4. Проверять всё командами из §9 и `docker compose logs --tail=30 app`.
5. После каждого значимого этапа — коммит + тег (как в §12).

---

## 12. Контрольная точка

```
commit c9fc2ef (HEAD -> main, tag: working-stage3-b1)
checkpoint: рабочая сборка — этапы 2/2.5/3 + детектор на сервере (B1)
```

Откаты: `git checkout working-stage3-b1` (просмотр), `git reset --hard working-stage3-b1` (жёсткий откат).
