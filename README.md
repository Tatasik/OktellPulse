# Oktell Pulse — серверная версия

Аналитика колл-центра Oktell: импорт CSV-отчётов, детектор диверсий, ролевая модель (admin / manager / operator), маскирование номеров клиентов, неизменяемый аудит.

Исходный прототип — одностраничный `index.html` с данными в localStorage (демо-контур). Цель — серверная версия для внутренней эксплуатации в локальной сети компании.

## Целевая архитектура

```text
Браузер (локалка / рабочий VPN, HTTP)
  |
  v
Docker: приложение (FastAPI)
  +-- статика фронтенда
  +-- REST API /api/v1 (авторизация, импорт, данные, аудит)
        |
        +-- PostgreSQL 19 (уже установлен на хосте)
```

Ключевые решения (обсуждены и зафиксированы в [docs/DEPLOY.md](docs/DEPLOY.md)):

- работа в локальной сети, **HTTP без TLS** (пока); доступ через рабочий VPN, наружу не публикуем;
- развёртывание в **Docker** — перенос на другой сервер = `git clone` + `docker compose up`;
- PostgreSQL на хосте, приложение подключается через `host.docker.internal`; для переносимости предусмотрен профиль `bundled-db`;
- хранение данных **не более 1 года** — регулярная очистка;
- экспорт пока ручной (CSV), архитектура оставляет место для автоматизации.

## Структура репозитория

```text
PROD_AUDIT.md             — аудит прототипа и обоснование переделок
docs/DEPLOY.md            — развёртывание, настройка PG, эксплуатация, бэкапы
docs/schema.sql           — схема PostgreSQL (документ для обзора)
docker-compose.yml        — app + опциональный bundled-db
backend/                  — FastAPI-приложение (этап 2)
  app/main.py             — точка входа: security headers, CSRF, /healthz
  app/config.py           — конфигурация из env
  app/db.py               — пул asyncpg, первый админ, аудит
  app/security.py         — Argon2id
  app/deps.py             — текущий пользователь по cookie, RBAC
  app/routers/auth.py     — login/logout/me/смена пароля, rate limit
  app/routers/users.py    — управление пользователями (admin), журнал аудита
  alembic.ini             — конфиг Alembic
  migrations/             — миграции схемы (0001_initial = этапы 2–5)
  static/index.html       — тестовая страница входа
frontend/                 — переработка прототипа под API (этап 4+)
```

## Что уже работает (этап 2 — серверная авторизация)

- инициализация схемы БД при первом старте, создание первого администратора из `FIRST_ADMIN_PASSWORD`;
- `POST /api/v1/auth/login` — Argon2id, HttpOnly-cookie, сессия 8 ч / 30 дней («запомнить»), rate limit 5 неудач → 30 с блокировки;
- `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, `POST /api/v1/auth/password` (смена своего пароля);
- `GET/POST/PATCH/DELETE /api/v1/users...` — управление пользователями, только admin; защита последнего активного администратора;
- `GET /api/v1/audit` — журнал аудита (append-only на уровне БД: UPDATE/DELETE запрещены триггером);
- аудит входов/выходов/действий с IP и user-agent;
- CSRF-защита (заголовок `X-Requested-With` на мутациях), security-заголовки, `/healthz`.

Реализовано: этапы 2, 2.5, 3 (импорт CSV и данные), 5 (детектор на сервере, B1+B2), 8.2 (автопересчёт после импорта/CRUD), 8.3 (удаление демо-наследия), 8.4/8.4b (маскирование, окно раскрытия номеров на 5 минут с серверным грантом, серверный экспорт, поиск по номеру).
Остались: 6 — эксплуатация (тесты, retention-очистка, мониторинг) и шифрование номеров на сервере (план — §8.7 в ReadmeOkPulse.md).

## Запуск на сервере

```bash
# однократно
git clone https://github.com/Tatasik/OktellPulse.git /opt/OktellPulse
cd /opt/OktellPulse
cp .env.example .env && nano .env   # задать PG_PASSWORD и FIRST_ADMIN_PASSWORD
docker compose up -d --build

# проверка
curl -s http://localhost:8090/healthz
# → {"status":"ok"}
```

Затем открыть `http://<ip-сервера>:8090`, войти под `admin` с паролем из `FIRST_ADMIN_PASSWORD` **и сменить его** (эндпоинт `/api/v1/auth/password`, смена его же завершает прочие сессии).

Обновление версии: `git pull && docker compose up -d --build`.

## Журнал изменений

- **2026-12-06, этап 8.4b** — маска переосмыслена: окно раскрытия номеров на 5 минут с серверным грантом
  (`POST /unmask/start|stop`, `GET /unmask/status`, fail-closed по серверным часам), причины не запрашиваются —
  в аудит пишутся факт и срок; клик по раскрытому номеру копирует его в буфер (http-fallback в `copyText`);
  поиск звонков по точному номеру по всей базе (`GET /calls?phone=`, admin|manager); экспорт без промпта причины;
  эндпоинт `/calls/{id}/reveal` удалён. Промпт-причины первой версии 8.4 не работали (перевёрнутая семантика
  чекбокса, clipboard недоступен на http) — см. §10.4 ReadmeOkPulse.md.
- **2026-12-05, этап 8.4** — ужесточение маскирования: раскрытие конкретного номера с причиной (`POST /calls/{id}/reveal`), серверный CSV-экспорт с проверкой прав (`GET /export/calls`), любое `unmask=1` требует причину; всё с аудит-записью и rate limit 60/час.
- **2026-12-05 — переход на Alembic**: `schema.sql`/`schema_v*.sql` заменены миграцией `0001_initial` (backend/migrations); при старте контейнера выполняется `alembic upgrade head`; действующему серверу — однократно `docker compose run --rm app alembic stamp head` **до** первого up с новым образом (см. DEPLOY.md).
- **2026-12-05, PR [#1](https://github.com/Tatasik/OktellPulse/pull/1) смержен в main** — предпродовые исправления:
  ручные записи реестра (schema_v5: `calls.report_id` допускает NULL; телефон обязателен при ручном создании),
  мутации реестра обёрнуты в транзакции вместе с пересчётом детектора и аудитом,
  явный перенос `employee_id` при смене ФИО учётки, очистка истекших блокировок брутфорса.

## Workflow разработки

- изменения через PR/коммиты в `main`; на сервере — только `git pull`;
- секреты только в `.env` на сервере, в git не попадают;
- схема БД: изменения — новой Alembic-миграцией (`alembic revision` в `backend/`); `docs/schema.sql` остаётся документом для обзора; контейнер применяет `alembic upgrade head` до старта приложения.
