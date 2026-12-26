# Запуск сайта (production)

Всё описано кодом в `infra/`: новый сервер поднимается по этой инструкции примерно за час.
Что где:

| Файл | Что это |
|---|---|
| `infra/docker-compose.prod.yml` | все сервисы: база, Redis, Medusa, CMS, витрина, Caddy |
| `infra/docker/Dockerfile` | сборка Medusa / CMS / витрины |
| `infra/caddy/Caddyfile` | HTTPS, заголовки безопасности, админки только с ваших IP |
| `infra/scripts/server-setup.sh` | первичная защита сервера |
| `infra/scripts/deploy.sh` | выкладка: бэкап → сборка → запуск |
| `infra/scripts/backup.sh`, `restore.sh` | бэкапы и восстановление |
| `infra/scripts/monitor.sh` | проверка сайта раз в минуту, оповещения в Telegram |

## 1. Что купить и подготовить

1. **Сервер (VPS) в РФ**: Ubuntu 24.04, **4 ядра, 8 ГБ памяти, 80 ГБ диска** — Timeweb Cloud, Selectel, Yandex Cloud
   (≈ 2–4 тыс. ₽/мес). Меньше 8 ГБ — сборка витрины будет падать.
2. **Хранилище S3 для фото товаров** — Yandex Object Storage или Selectel (публичный бакет, ≈ 100–300 ₽/мес).
3. **Хранилище для бэкапов у другого провайдера** (ТЗ, п. 8.5): если сервер в Timeweb — бэкапы в Yandex Object Storage, и наоборот.
4. **Домен** laflamme.ru: в DNS у регистратора — A-записи на IP сервера для
   `laflamme.ru`, `www.laflamme.ru`, `admin.laflamme.ru`, `cms.laflamme.ru`.
5. Ключи: боевой терминал Т-Банка, СДЭК (ЛК → Интеграция), SMTP почты, Telegram-бот, токен МойСклад, номер счётчика Метрики.
6. SSH-ключ на вашем компьютере (Windows: `ssh-keygen` в PowerShell) — его открытую часть (`.pub`) провайдер просит при создании сервера.

## 2. Настройка сервера (один раз)

```bash
ssh root@IP_СЕРВЕРА
curl -fsSL https://raw.githubusercontent.com/euphoria22/lflame/main/infra/scripts/server-setup.sh -o setup.sh
SSH_PORT=2222 bash setup.sh
```
После этого вход только так:
`ssh -p 2222 deploy@IP_СЕРВЕРА` (root и пароли отключены).

Код на сервер:
```bash
git clone https://github.com/euphoria22/lflame.git ~/lflame
```

## 3. Настройки

```bash
cd ~/lflame
SITE_DOMAIN=laflamme.ru ADMIN_ALLOW_IPS="ваш.ip" bash infra/scripts/init-env.sh   # пароли и секреты создаются сами
nano infra/.env.backend    # ключи интеграций
```

## 4. Первый запуск

```bash
bash infra/scripts/deploy.sh
```
Первый раз витрина соберётся без ключа витрины. Дальше:
1. Создать администратора: `docker compose -f infra/docker-compose.prod.yml --env-file infra/.env exec backend npx medusa user -e ваша@почта -p ПАРОЛЬ`
   (пароль от 14 символов).
2. Начальная настройка магазина (регион Россия, склад, самовывоз, ключ витрины) выполняется сама при первом запуске
   (`src/migration-scripts`). Способы доставки и оплаты:
   `... exec backend npx medusa exec ./src/scripts/setup-delivery.js` и `... exec backend npx medusa exec ./src/scripts/setup-payments.js`.
3. Ключ витрины deploy.sh берёт из базы и записывает в infra/.env сам.
4. Синхронизация с МойСклад: админка → «МойСклад» → «Синхронизировать сейчас» (фото уйдут в S3).
5. Пользователь CMS: `... exec cms npm run create-user -w @lflame/cms -- почта пароль`.
   Вход в CMS: https://cms.laflamme.ru/cms (не /admin).
6. Ещё раз `bash infra/scripts/deploy.sh` — витрина соберётся с каталогом.

## 5. Бэкапы и мониторинг

Бэкап — обе базы (Medusa и CMS) и файлы CMS, зашифрованные паролем `BACKUP_PASSPHRASE`, каждые 6 часов: 7 дней на сервере и 30 дней в S3-хранилище другого провайдера (Beget). Фото товаров лежат в своём S3 и заново подтягиваются из МойСклад.

Настройка (один раз): создать бакет в S3 Beget и ключ доступа, затем на сервере

```
bash infra/scripts/set-secret.sh BACKUP_S3_ENDPOINT infra/.env     # https://s3.ru1.storage.beget.cloud (как в панели Beget)
bash infra/scripts/set-secret.sh BACKUP_S3_BUCKET infra/.env       # имя бакета
bash infra/scripts/set-secret.sh BACKUP_S3_ACCESS_KEY infra/.env
bash infra/scripts/set-secret.sh BACKUP_S3_SECRET_KEY infra/.env
bash infra/scripts/backup-setup.sh                                 # пароль шифрования, пробный бэкап, расписание
```

Вместо S3 можно отправлять бэкапы по SFTP на другой хостинг, например Beget (в панели — включить «SSH-доступ»):

```
bash infra/scripts/set-secret.sh BACKUP_SFTP_HOST infra/.env       # midassic.beget.tech
bash infra/scripts/set-secret.sh BACKUP_SFTP_USER infra/.env       # логин хостинга
bash infra/scripts/set-secret.sh BACKUP_SFTP_PASSWORD infra/.env   # пароль хостинга
bash infra/scripts/backup-setup.sh
```

`backup-setup.sh` создаёт пароль шифрования (показывает один раз — сохранить отдельно от сервера!), делает пробный бэкап, проверяет, что он дошёл до хранилища, и ставит в cron бэкап каждые 6 часов и проверку сайта раз в минуту. Если бэкапа нет больше суток или он не дошёл до хранилища — сообщение в Telegram (`monitor.sh`).

Восстановление: `bash infra/scripts/restore.sh infra/backups/<файл>` (или скачать файл из хранилища: `rclone copy backup:<бакет>/<файл> infra/backups/` после `. infra/scripts/lib-env.sh; load_env infra/.env; setup_backup_remote`). Раз в месяц — тестовое восстановление, записать в журнал ниже.

## 6. Включить индексацию

Когда сайт проверен: `INDEXING=on` в infra/.env → `bash infra/scripts/deploy.sh`. Затем Вебмастер, Search Console, sitemap.

## 7. Обновления

Вручную на сервере: `bash infra/scripts/deploy.sh` (бэкап → сборка → запуск, 5–10 минут).
Или с GitHub: Actions → Deploy → Run workflow (секреты SSH_HOST, SSH_PORT, SSH_USER, SSH_KEY; для автовыкладки после
каждого успешного CI — переменная AUTO_DEPLOY=true).

Выкладка с изменением базы: сначала `bash infra/scripts/release-check.sh <разовые скрипты>` — бэкап разворачивается в отдельную базу, миграции проверяются на ней. После этого `deploy.sh` выложит только проверенный коммит и образ Medusa; передумали — `deploy.sh --without-check`.
Откат на прежнюю версию без пересборки: `bash infra/scripts/rollback.sh <метка>`. Пример порядка — [deploy-history-2026-12.md](./deploy-history-2026-12.md).

## Безопасность — что уже сделано (ТЗ, п. 8)

- наружу открыты только 80/443 и SSH на своём порту; SSH только по ключу, без root; fail2ban; автообновления;
- база, Redis, Medusa и CMS не видны из интернета;
- админка Medusa (admin.) — открыта с любого адреса, вход: пароль + приложение-аутентификатор (включается в профиле), не больше 10 попыток за 15 минут с адреса, о каждом входе — сообщение в Telegram; CMS (cms.) — только с IP из `ADMIN_ALLOW_IPS`; вебхуки и фото — открыты;
- HTTPS с автопродлением, HSTS, CSP и другие заголовки;
- все сервисы в Docker не от root; миграции автоматически; бэкап перед каждой выкладкой;
- бэкапы каждые 6 часов, шифрование, хранение 30 дней у другого провайдера;
- мониторинг каждую минуту: сайт, Medusa, диск, SSL, свежесть бэкапа — оповещения в Telegram;
- CI: линтер, типы, тесты, `npm audit`; Dependabot — обновления зависимостей.

## Журнал тестовых восстановлений

| Дата | Бэкап | Результат | Кто |
|---|---|---|---|

## Поисковики и товарные фиды (после включения INDEXING=on)

- **Яндекс Вебмастер**: подтвердить сайт, отправить `https://laflamme.ru/sitemap.xml`, регион сайта — Россия.
- **Товары в Яндексе**: Вебмастер → «Товары и цены» (или Яндекс Бизнес → «Товары») → фид `https://laflamme.ru/feed/yandex.xml`.
- **Google Merchant Center**: фид `https://laflamme.ru/feed/google.xml`.
- **IndexNow** включается сам вместе с индексацией: раз в 15 минут Medusa сообщает Яндексу об изменённых товарах
  (ключ — `https://laflamme.ru/indexnow-key.txt`, выводится из REVALIDATE_SECRET).

## Сеть Docker (MTU)

В облаке размер сетевого пакета часто меньше стандартного (REG.RU Cloud — 1450). Внутренняя сеть Docker
настроена на него (`DOCKER_MTU` в infra/.env, по умолчанию 1450). Если на новом сервере `ip link` показывает
другой mtu у основной сетевой карты — укажите его в DOCKER_MTU и пересоздайте сеть:
`docker compose … down && docker compose … up -d` (данные в томах сохраняются).

