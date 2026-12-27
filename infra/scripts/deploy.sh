#!/usr/bin/env bash
# Выкладка новой версии на сервер (ТЗ, п. 8.1): бэкап → сборка → запуск. Запуск из папки проекта:
#   bash infra/scripts/deploy.sh
#   bash infra/scripts/deploy.sh --bootstrap — только первая установка на пустом сервере (ТЗ, п. 8.1)
# На работающем сайте изменение сборки Medusa требует release-check.sh.
# После release-check.sh выкладывается ровно проверенная версия: без git pull, Medusa — из проверенного образа.
# Проверка не прошла, устарела, код изменился или был откат — остановка до любых изменений.
# Порядок важен: витрина при сборке берёт данные у Medusa и CMS, поэтому они поднимаются первыми.
set -euo pipefail
cd "$(dirname "$0")/../.."
COMPOSE="docker compose -f infra/docker-compose.prod.yml --env-file infra/.env"

[ -f infra/.env ] || { echo "Нет infra/.env — скопируйте infra/prod.env.template и заполните"; exit 1; }
[ -f infra/.env.backend ] || { echo "Нет infra/.env.backend — скопируйте infra/backend.env.template и заполните"; exit 1; }

wait_for() { # $1 — адрес, $2 — название, $3 — сервис (для журнала при ошибке)
  echo "   ждём $2 (первый запуск — до 6 минут)…"
  for _ in $(seq 1 180); do curl -fs --max-time 5 -o /dev/null "$1" && return 0; sleep 2; done
  echo "Не дождались: $2. Последние строки журнала:"
  $COMPOSE logs --tail 60 "$3"
  exit 1
}

stop() { echo "СТОП. $1" >&2; exit 1; }
mkdir -p infra/.deploy-state
exec 9>>infra/.deploy-state/release.lock
flock -n 9 || stop "Уже идёт проверка, выкладка или откат"

CHECKED=infra/.deploy-state/checked; PINNED=""
checked() { sed -n "s/^$1=//p" "$CHECKED"; }
image_of() {
  local cid
  cid=$($COMPOSE ps -q "$1") || return 1
  [[ -n $cid && $cid != *$'\n'* ]] || return 1
  docker inspect -f '{{.Image}}' "$cid"
}
same_code() { # код на диске — тот, что проверяли; иначе в сборку попадёт другая версия
  local head changes
  head=$(git rev-parse --verify HEAD) && changes=$(git status --porcelain --untracked-files=no) || stop "Не удалось прочитать версию кода"
  [ "$head" = "$REV" ] || stop "Код изменился после проверки: проверен ${REV:0:7}, сейчас ${head:0:7}. $1"
  [ -z "$changes" ] || stop "Файлы на сервере изменены после проверки. $1"
}
BOOTSTRAP=""
if (( $# > 1 )); then stop "Слишком много параметров"; fi
case "${1:-}" in
  "") ;;
  --bootstrap)
    [ ! -e "$CHECKED" ] && [ ! -e infra/.deploy-state/backend ] || stop "Найдены данные предыдущей установки"
    existing=$($COMPOSE ps --all -q) || stop "Не удалось проверить контейнеры"
    volumes=$(docker volume ls -q) || stop "Не удалось проверить тома"
    if [ -n "$existing" ] || grep -Fxq lflame_pgdata <<< "$volumes"; then
      stop "На сервере уже есть контейнеры или данные магазина"
    fi
    BOOTSTRAP=1 ;;
  *) stop "Неизвестный параметр. Для обновления Medusa сначала выполните release-check.sh" ;;
esac
AGAIN="Проверьте состояние сервисов и повторите infra/scripts/release-check.sh"
if [ -e "$CHECKED" ]; then
  case "$(checked RESULT)" in
    ok) ;;
    rollback) stop "После отката нужна новая проверка. $AGAIN" ;;
    *) stop "Последняя проверка не прошла. $AGAIN" ;;
  esac
  REV=$(checked REV); IMAGE=$(checked IMAGE); CANDIDATE=$(checked CANDIDATE); LABEL=$(checked LABEL); TIME=$(checked TIME)
  [[ $REV =~ ^[a-f0-9]{40,64}$ && $IMAGE =~ ^sha256:[0-9a-f]{64}$ && $TIME =~ ^[0-9]+$ && -n $CANDIDATE && -n $LABEL ]] || stop "Итог проверки повреждён. $AGAIN"
  [[ $LABEL =~ ^before-[0-9]{8}-([0-9]{4}|[0-9]{6}-[a-z0-9]{12})$ && $CANDIDATE =~ ^lflame-backend:check-[a-z0-9]+$ ]] || stop "Неверные метки образов. $AGAIN"
  [[ $TIME =~ ^[1-9][0-9]{9,10}$ ]] || stop "Неверное время проверки. $AGAIN"
  NOW=$(date +%s) || stop "Нет системного времени"
  (( TIME <= NOW && NOW - TIME <= 86400 )) || stop "Проверка старше суток или датирована будущим. $AGAIN"
  same_code "$AGAIN"
  [ "$(docker image inspect -f '{{.Id}}' "$CANDIDATE" 2>/dev/null)" = "$IMAGE" ] || stop "Проверенный образ Medusa не найден. $AGAIN"
  # Восстановить нужно все три сервиса. Проверяем каждую метку до запуска миграций.
  for s in backend cms storefront; do
    saved=$(checked "PREV_${s^^}") || stop "Нет данных для отката $s. $AGAIN"
    image=$(docker image inspect -f '{{.Id}}' "lflame-$s:$LABEL") || stop "Нет образа для отката $s. $AGAIN"
    [[ $saved =~ ^sha256:[0-9a-f]{64}$ && $image == "$saved" ]] || stop "Образ для отката $s изменился. $AGAIN"
  done
  RUNNING=$(image_of backend) || stop "Не удалось узнать работающую версию. $AGAIN"
  # Новый образ уже запущен — это повтор выкладки, прерванной после Medusa
  [[ $RUNNING =~ ^sha256:[0-9a-f]{64}$ ]] || stop "Неизвестен текущий образ Medusa. $AGAIN"
  [ "$RUNNING" = "$IMAGE" ] || [ "$RUNNING" = "$(checked PREV_BACKEND)" ] || stop "Работает другая Medusa. $AGAIN"
  PINNED=1
fi

# Каждая часть сайта пересобирается, только если поменялся её код или настройки, которые попадают в сборку:
# раньше любая правка пересобирала всё (Docker копирует в сборку весь репозиторий) — выкладка шла 40–60 минут
STATE=infra/.deploy-state
mkdir -p "$STATE"
fingerprint() { # $1 — сервис
  {
    case $1 in
      photobg) git rev-parse HEAD:infra/photobg || exit 1 ;;
      *) git rev-parse "HEAD:apps/$1" HEAD:infra/docker HEAD:package.json HEAD:package-lock.json HEAD:turbo.json || exit 1 ;;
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

# Если меняется только витрина или CMS, оставляем уже запущенную Medusa.
# Ни отсутствие файла checked, ни FORCE=1 не разрешают сборку новой Medusa.
unchanged_backend() {
  local previous current running latest changes
  [ "${FORCE:-}" != 1 ] || stop "Для пересборки нужна проверка. $AGAIN"
  previous=$(cat "$STATE/backend" 2>/dev/null) || stop "Нет подтверждённой версии Medusa. $AGAIN"
  current=$(fingerprint backend) || stop "Не удалось определить версию Medusa"
  [[ $current =~ ^[a-f0-9]{16}$ && $previous == "$current" ]] || stop "Изменились файлы сборки Medusa. $AGAIN"
  changes=$(git status --porcelain --untracked-files=no) || stop "Не удалось проверить файлы"
  [ -z "$changes" ] || stop "Есть изменения файлов на сервере. $AGAIN"
  running=$(image_of backend) || stop "Не удалось узнать работающую версию Medusa"
  latest=$(docker image inspect -f '{{.Id}}' lflame-backend:latest) || stop "Нет локального образа Medusa"
  [[ $running =~ ^sha256:[0-9a-f]{64}$ && $running == "$latest" ]] || stop "Образ отличается от работающего. $AGAIN"
  if [ -n "${IMAGE:-}" ] && [ "$running" != "$IMAGE" ]; then stop "Medusa сменилась во время обновления"; fi
  IMAGE=$running
}

if [ -n "$PINNED" ]; then
  echo "== Проверенная версия ${REV:0:7} (метка для отката $LABEL)"
elif [ -z "$BOOTSTRAP" ]; then
  IMAGE=""
  unchanged_backend
  echo "== Обновляем код"
  git pull --ff-only
  unchanged_backend
fi

# ТЗ, п. 8.5. Отказ Docker и остановленный PostgreSQL запрещают выкладку.
if [ -z "$BOOTSTRAP" ]; then
  echo "== Бэкап базы перед выкладкой"
  pg=$($COMPOSE ps postgres --status running -q) || stop "Не удалось проверить PostgreSQL"
  [ -n "$pg" ] || stop "PostgreSQL не запущен. Бэкап не создан"
  log=$(mktemp)
  trap 'rm -f -- "$log"' EXIT
  stamp=$(date +%s%N) || stop "Не удалось создать метку бэкапа"
  bash infra/scripts/backup.sh "pre-deploy-$stamp" | tee "$log" || stop "Не удалось создать или отправить свежий бэкап"
  file=$(sed -n 's/^Бэкап: \(.*\) (.*/\1/p' "$log") || stop "Нет имени бэкапа"
  [ -s "$file" ] || stop "Свежий бэкап отсутствует или пуст"
  if [ -n "$PINNED" ]; then
    grep -q '^Отправлен в ' "$log" || stop "Нет подтверждения отправки свежего бэкапа"
  fi
fi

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
if [ -n "$PINNED" ]; then
  same_code "$AGAIN"
  docker tag "$IMAGE" lflame-backend:latest
elif [ -n "$BOOTSTRAP" ]; then
  $COMPOSE build backend
else
  unchanged_backend
fi
$COMPOSE up -d --no-build postgres redis backend
wait_for http://127.0.0.1:9000/health "Medusa" backend
if [ -z "$BOOTSTRAP" ]; then
  [ "$(image_of backend)" = "$IMAGE" ] || stop "Запущена другая Medusa${LABEL:+. Откат: bash infra/scripts/rollback.sh $LABEL}"
fi
if [ -n "$PINNED" ]; then
  PARTLY="Medusa уже новая, остальное прежнее. Откат: bash infra/scripts/rollback.sh $LABEL"
fi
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
[ -z "$PINNED" ] || same_code "$PARTLY"
$COMPOSE up -d cms
wait_for http://127.0.0.1:3001/cms "CMS" cms
built cms

echo "== Витрина"
# Сборка берёт каталог у Medusa и CMS — убеждаемся, что обе отвечают (могли перезапуститься)
wait_for http://127.0.0.1:9000/health "Medusa" backend
wait_for http://127.0.0.1:3001/cms "CMS" cms
if need_build storefront; then $COMPOSE build --build-arg BUILD_ID="$(date +%s)" storefront; fi
[ -z "$PINNED" ] || same_code "$PARTLY"
$COMPOSE up -d storefront caddy
built storefront
# Правки Caddyfile (заголовки безопасности, домены) — без перезапуска Caddy не применяются
$COMPOSE exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || $COMPOSE restart caddy

# «Готово» — только когда витрина отвечает. Без </dev/null команда под timeout читает терминал и встаёт на паузу навсегда
for n in $(seq 1 90); do
  if timeout 15s $COMPOSE exec -T storefront node -e 'fetch("http://127.0.0.1:8000/", { signal: AbortSignal.timeout(10000) }).then(async (r) => process.exit(r.ok && (await r.text()).trim() ? 0 : 1)).catch(() => process.exit(1))' </dev/null; then break; fi
  if [ "$n" = 90 ]; then $COMPOSE logs --tail 60 storefront; stop "Витрина не отвечает${LABEL:+. Откат: bash infra/scripts/rollback.sh $LABEL}"; fi
  sleep 2
done

if [ -n "$PINNED" ]; then rm -f "$CHECKED"; docker image rm --no-prune "$CANDIDATE" >/dev/null || true; fi
docker image prune -f >/dev/null
echo "== Готово: https://$(grep ^SITE_DOMAIN= infra/.env | cut -d= -f2)"
