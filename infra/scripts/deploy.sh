#!/usr/bin/env bash
# Выкладка новой версии на сервер (ТЗ, п. 8.1): бэкап → сборка → запуск. Запуск из папки проекта:
#   bash infra/scripts/deploy.sh
#   FORCE=1 bash infra/scripts/deploy.sh — пересобрать всё, даже то, что не менялось
# Порядок важен: витрина при сборке берёт данные у Medusa и CMS, поэтому они поднимаются первыми.
set -euo pipefail
cd "$(dirname "$0")/../.."
COMPOSE="docker compose -f infra/docker-compose.prod.yml --env-file infra/.env"

[ -f infra/.env ] || { echo "Нет infra/.env — скопируйте infra/prod.env.template и заполните"; exit 1; }
[ -f infra/.env.backend ] || { echo "Нет infra/.env.backend — скопируйте infra/backend.env.template и заполните"; exit 1; }

wait_for() { # $1 — адрес, $2 — название, $3 — сервис (для журнала при ошибке)
  echo "   ждём $2 (первый запуск — до 6 минут)…"
  for _ in $(seq 1 180); do curl -fs -o /dev/null "$1" && return 0; sleep 2; done
  echo "Не дождались: $2. Последние строки журнала:"
  $COMPOSE logs --tail 60 "$3"
  exit 1
}

# Каждая часть сайта пересобирается, только если поменялся её код или настройки, которые попадают в сборку:
# раньше любая правка пересобирала всё (Docker копирует в сборку весь репозиторий) — выкладка шла 40–60 минут
STATE=infra/.deploy-state
mkdir -p "$STATE"
fingerprint() { # $1 — сервис
  {
    case $1 in
      photobg) git rev-parse HEAD:infra/photobg ;;
      *) git rev-parse "HEAD:apps/$1" HEAD:infra/docker HEAD:package.json HEAD:package-lock.json HEAD:turbo.json ;;
    esac
    # Настройки из infra/.env, которые вшиваются в сборку (сами значения не сохраняются — только отпечаток)
    case $1 in
      cms) grep -E '^(CMS_DOMAIN|POSTGRES_USER|POSTGRES_PASSWORD|PAYLOAD_SECRET)=' infra/.env || true ;;
      storefront) grep -E '^(SITE_DOMAIN|CMS_DOMAIN|MEDUSA_PUBLISHABLE_KEY|YM_ID|IMAGES_CDN_URL|INDEXING)=' infra/.env || true ;;
    esac
  } | sha256sum | cut -c1-16
}
need_build() { # $1 — сервис; нет — пишет «без изменений»
  [ "${FORCE:-}" = 1 ] && return 0
  [ -n "$($COMPOSE images -q "$1" 2>/dev/null)" ] || return 0
  [ "$(cat "$STATE/$1" 2>/dev/null)" = "$(fingerprint "$1")" ] || return 0
  echo "   $1: без изменений — не пересобираем"
  return 1
}
built() { fingerprint "$1" > "$STATE/$1"; }

echo "== Обновляем код"
git pull --ff-only

echo "== Бэкап базы перед выкладкой"
if $COMPOSE ps postgres --status running -q | grep -q .; then bash infra/scripts/backup.sh pre-deploy; fi

[ -s infra/certs/russian-trusted-ca.pem ] || bash infra/scripts/ru-ca.sh || echo "ВНИМАНИЕ: нет сертификатов Минцифры — оплата Т-Банка может не работать"

echo "== Сервис фона фото"
# Нейросеть (~180 МБ) хранится на сервере в infra/photobg/models и при сборке не скачивается.
# Нет файла — забираем из уже работающего сервиса; нет и его — сборка скачает сама (долго, GitHub с сервера медленный)
MODEL=infra/photobg/models/isnet-general-use.onnx
if [ ! -s "$MODEL" ]; then
  CID=$($COMPOSE ps -aq photobg 2>/dev/null | head -1)
  if [ -n "$CID" ] && docker cp "$CID:/models/isnet-general-use.onnx" "$MODEL" 2>/dev/null; then
    echo "   нейросеть сохранена на сервере — больше не скачивается"
  fi
fi
if need_build photobg; then
  if $COMPOSE build photobg && $COMPOSE up -d photobg; then built photobg; else echo "ВНИМАНИЕ: сервис фона фото не запустился — сайт работает, фото не обрабатываются"; fi
else
  $COMPOSE up -d photobg
fi

echo "== База, Redis, Medusa"
if need_build backend; then $COMPOSE build backend; fi
$COMPOSE up -d postgres redis backend
wait_for http://127.0.0.1:9000/health "Medusa" backend
built backend

# Ключ витрины (публичный, не секрет) создаётся при первом запуске Medusa — подставляем сами
if ! grep -q '^MEDUSA_PUBLISHABLE_KEY=.' infra/.env; then
  KEY=$($COMPOSE exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d lflame_medusa -Atc "select token from api_key where type = '"'"'publishable'"'"' and revoked_at is null and deleted_at is null order by created_at limit 1"')
  if [ -n "$KEY" ]; then
    sed -i "s|^MEDUSA_PUBLISHABLE_KEY=.*|MEDUSA_PUBLISHABLE_KEY=$KEY|" infra/.env
    echo "   ключ витрины записан в infra/.env"
  else
    echo "Нет ключа витрины в базе — создайте его в админке (Настройки → Publishable API keys)"; exit 1
  fi
fi

echo "== CMS"
if need_build cms; then $COMPOSE build cms; fi
$COMPOSE up -d cms
wait_for http://127.0.0.1:3001/cms "CMS" cms
built cms

echo "== Витрина"
# Сборка берёт каталог у Medusa и CMS — убеждаемся, что обе отвечают (могли перезапуститься)
wait_for http://127.0.0.1:9000/health "Medusa" backend
wait_for http://127.0.0.1:3001/cms "CMS" cms
if need_build storefront; then $COMPOSE build --build-arg BUILD_ID="$(date +%s)" storefront; fi
$COMPOSE up -d storefront caddy
built storefront
# Правки Caddyfile (заголовки безопасности, домены) — без перезапуска Caddy не применяются
$COMPOSE exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || $COMPOSE restart caddy

docker image prune -f >/dev/null
echo "== Готово: https://$(grep ^SITE_DOMAIN= infra/.env | cut -d= -f2)"
