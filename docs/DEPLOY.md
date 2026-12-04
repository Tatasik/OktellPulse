# Oktell Pulse — план развёртывания и эксплуатация

Дата: 2026-11-29. Решения зафиксированы по итогам обсуждения с заказчиком.

## Исходные условия

| Параметр | Решение |
|---|---|
| Пользователи | 1 админ + 2 руководителя + до 20 операторов (≤ 23) |
| Сеть | Локальная сеть компании, доступ через рабочий VPN. В интернет не публикуем |
| TLS | Не используется (HTTP). Заголовки безопасности настраиваем на уровне приложения |
| Интернет на сервере | Есть — для pullа образов и зависимостей |
| Развёртывание | Docker Compose; переносимость — приоритет |
| База данных | PostgreSQL 19 уже установлен на сервере (host install, apt) |
| Хранение данных | Не более 1 года |
| Экспорт | Пока ручной (CSV из UI); предусмотреть место для автоматизации |
| Масштаб данных | Демо: ~500 событий за месяц по 5 отчётам; в проде — до нескольких тысяч событий/день. Лёгкий стек достаточен |

## Схема размещения

```text
сервер (Ubuntu, LAN IP 192.168.x.x)
├── PostgreSQL 19 (хост, порт 5432)
└── Docker
    └── oktell-pulse (FastAPI + статика, порт 8090)

доступ: сотрудники → VPN → http://<ip-сервера>:8090
```

## Пошаговая настройка PostgreSQL на сервере

### Шаг 1. Сгенерировать пароль БД

```bash
openssl rand -base64 24
```

Сохраните значение — оно пойдёт в `.env` (переменная `PG_PASSWORD`) и в шаг 2. В git не коммитить.

### Шаг 2. Создать пользователя и базу

```bash
sudo -u postgres psql
```

```sql
CREATE USER oktell_pulse WITH PASSWORD 'СЮДА_ПАРОЛЬ_ИЗ_ШАГА_1';
CREATE DATABASE oktell_pulse OWNER oktell_pulse;
\q
```

Больше ничего выдавать не нужно: владелец базы получает все права внутри неё и не является суперпользователем кластера.

Важно: SQL-команды вводятся внутри psql (приглашение `postgres=#`), а не в bash. `\q` — выход в shell.

### Шаг 3. Узнать пути конфигурационных файлов

```bash
sudo -u postgres psql -c "SHOW config_file;"
sudo -u postgres psql -c "SHOW hba_file;"
```

Для apt-установки это обычно `/etc/postgresql/19/main/postgresql.conf` и `/etc/postgresql/19/main/pg_hba.conf`.

### Шаг 4. postgresql.conf — куда слушать

```bash
sudo nano /etc/postgresql/19/main/postgresql.conf
```

Найти закомментированную строку `#listen_addresses` и заменить:

```text
listen_addresses = '*'
```

Сервер смотрит на все интерфейсы, но доступ ограничивает `pg_hba.conf` (шаг 5): подключение примут только с самого хоста и из docker-подсети. Машина в локалке, в интернет не публикуется. Если хотите жёстче — вместо `'*'` перечислите адреса: `'localhost,172.17.0.1'` (172.17.0.1 — шлюз docker-моста; при создании compose-сетей подсеть может отличаться, проверьте `ip addr show docker0`).

### Шаг 5. pg_hba.conf — кому можно

```bash
sudo nano /etc/postgresql/19/main/pg_hba.conf
```

Добавить **в самое начало файла** (правила применяются сверху вниз, наша запись должна оказаться выше любых общих правил вида `host all all ...`):

```text
# Oktell Pulse: приложение в docker
host  oktell_pulse  oktell_pulse  127.0.0.1/32   scram-sha-256
host  oktell_pulse  oktell_pulse  172.16.0.0/12  scram-sha-256
```

Первая строка — проверки с самого хоста, вторая — из docker-контейнеров (стандартные подсети docker лежат в диапазоне 172.16.0.0/12).

### Шаг 6. Применить конфигурацию

```bash
sudo systemctl restart postgresql
sudo systemctl status postgresql   # должно быть active без ошибок
```

### Шаг 7. Проверка с хоста

```bash
PGPASSWORD='СЮДА_ПАРОЛЬ' psql -h 127.0.0.1 -U oktell_pulse -d oktell_pulse -c "SELECT current_user, current_database();"
```

Ожидаемый результат: `oktell_pulse | oktell_pulse`. Если «password authentication failed» — проверьте пароль и шаг 5; если «connection refused» — шаг 4 и рестарт.

### Шаг 8 (опционально). Проверка из docker до появления бэкенда

```bash
docker run --rm --add-host host.docker.internal:host-gateway \
  -e PGPASSWORD='СЮДА_ПАРОЛЬ' postgres:19-alpine \
  psql -h host.docker.internal -U oktell_pulse -d oktell_pulse -c "SELECT 1;"
```

Если вернулось `1` — контейнер видит базу, подготовка завершена. Дальше остаётся склонировать репозиторий, создать `.env` из `.env.example` и дождаться этапа 2 (бэкенд).

## Troubleshooting: предупреждение о версии правила сортировки (collation version)

Симптом: при входе в psql — `ПРЕДУПРЕЖДЕНИЕ: несовпадение версии для правила сортировки`, а `CREATE DATABASE` падает с ошибкой про базу-шаблон `template1`.

Причина: системная библиотека glibc обновилась (например, 2.35 → 2.39 после apt upgrade), а PostgreSQL помнит, с какой версией сортировки созданы базы. Текстовая сортировка может измениться, поэтому PG просит пересобрать зависимые объекты и подтвердить новую версию. До подтверждения создание новых баз из шаблона блокируется.

Лечение (REINDEX мгновенный, пока баз мало):

```bash
sudo -u postgres psql -d template1 -c "REINDEX DATABASE template1;"
sudo -u postgres psql -d template1 -c "ALTER DATABASE template1 REFRESH COLLATION VERSION;"

sudo -u postgres psql -d postgres -c "REINDEX DATABASE postgres;"
sudo -u postgres psql -d postgres -c "ALTER DATABASE postgres REFRESH COLLATION VERSION;"
```

Затем `sudo -u postgres psql -c "\l"` — если у других баз при подключении то же предупреждение, повторить пару `REINDEX DATABASE имя;` + `ALTER DATABASE имя REFRESH COLLATION VERSION;` для каждой (REINDEX выполняется изнутри соответствующей базы).

После этого `CREATE DATABASE` работает как обычно.

## Запуск / обновление

```bash
cd /opt/oktell-pulse
git pull
docker compose up -d --build
```

Конфигурация — только через `.env` (создаётся из `.env.example`), секреты в git не попадают.

### Миграции схемы (Alembic, с 2026-12-05)

Схема БД ведётся в Alembic (`backend/migrations`). Контейнер при старте сам
выполняет `alembic upgrade head` до запуска приложения.

**Однократно на действующем сервере** — схема уже накатана старым способом,
поэтому помечаем базу как актуальную, ничего не выполняя. Строго ДО первого
up с новым образом, иначе контейнер уйдёт в crash-loop (миграция 0001
наткнётся на уже существующие таблицы):

```bash
git pull && docker compose build
docker compose run --rm app alembic stamp head
docker compose up -d
docker compose exec app alembic current   # должно показать 0001 (head)
```

**Новая миграция** (в рабочей копии, затем PR):

```bash
cd backend
alembic revision -m "краткое описание"
# описать upgrade() в backend/migrations/versions/<hash>_*.py
```

**Новые установки** (чистая БД, в том числе профиль bundled-db) ничего
штамповать не должны: `upgrade head` создаст всю схему с нуля — миграция
0001_initial` содержит ровно то, что раньше давали `schema.sql` + v2–v5.

## Хранение и очистка (retention ≤ 1 года)

- Бизнес-данные (`reports`, `calls`, `hourly_stats`, `ops_daily`, `status_log`, `episodes`) — удалять записи старше 365 дней.
- `audit_log` — тот же срок (хранить дольше года не требуется; если требование изменится — параметр RETENTION_DAYS настраивается).
- Реализация: фоновая задача приложения раз в сутки (или `pg_cron` на хосте — решить на этапе 6).
- Исходные CSV: хранить копии не дольше месяца (опционально, для переразбора ошибок импорта).

## Бэкапы

```bash
# cron, ежедневно ночью; хранить 14 дней
pg_dump -Fc -U oktell_pulse oktell_pulse > /var/backups/oktell-pulse/$(date +\%F).dump
```

Раз в квартал — тестовое восстановление из дампа. Пока БД одна и на хосте, бэкап покрывает всё; при переходе на `bundled-db` бэкапить тем же `pg_dump` внутрь контейнера.

## Безопасность в контуре HTTP без TLS

Поскольку трафик идёт по локалке/VPN в открытом виде:

- пароли — Argon2id, токены сессий в cookie `HttpOnly; SameSite=Lax` (без `Secure`, т.к. HTTP);
- CSRF-защита для cookie-сессий обязательна;
- rate limit на login / unmask / export;
- маскирование номеров выполняет сервер — полный номер не отдаётся операторам никогда;
- каждый показ полного номера — запись в `audit_log` (кто, когда, IP, что смотрел);
- security-заголовки: `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (HSTS не нужен без TLS);
- шрифты и ассеты — self-host, без внешних CDN.

## Открытые вопросы (решить по ходу этапов)

1. Порт публикации: 8090 или 80? (80 удобнее для пользователей, но может быть занят.)
2. Шифрование номеров в БД (pgcrypto) — нужно ли на этом масштабе?
3. Очистка retention: силами приложения или pg_cron на хосте.
4. Нужен ли отдельный worker-контейнер для импорта, или хватит фоновой задачи в приложении (объёмы маленькие — вероятно, хватит).
