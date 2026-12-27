#!/usr/bin/env bash
# Откат сайта на прежнюю версию без пересборки (docs/deploy-history-2026-12.md). Восстановление из бэкапа не выполняется. При запуске Medusa выполняет db:migrate.
#   bash infra/scripts/rollback.sh                  — показать метки
#   bash infra/scripts/rollback.sh before-20261226-143706-a1b2c3d4e5f6
set -euo pipefail
cd "$(dirname "$0")/../.."
C=(docker compose -f infra/docker-compose.prod.yml --env-file infra/.env)
LABEL="${1:-}"
if [ -z "$LABEL" ]; then echo "Метки прежних версий:"; docker images lflame-backend --format '{{.Tag}}' | grep '^before-' || echo "нет"; exit 1; fi
mkdir -p infra/.deploy-state
exec 9>>infra/.deploy-state/release.lock
flock -n 9 || { echo "СТОП. Уже идёт проверка, выкладка или откат" >&2; exit 1; }
[[ $LABEL =~ ^before-[0-9]{8}-([0-9]{4}|[0-9]{6}-[a-z0-9]{12})$ ]] || { echo "СТОП. Укажите метку из отчёта проверки"; exit 1; }
SERVICES="backend cms storefront"
declare -A expected
for s in $SERVICES; do
  expected[$s]=$(docker image inspect -f '{{.Id}}' "lflame-$s:$LABEL") || { echo "Нет версии $LABEL для $s. Ничего не изменено"; exit 1; }
  [[ ${expected[$s]} =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "Невозможно определить образ $s. Ничего не изменено"; exit 1; }
done
probe() {
  case "$1" in
    backend) curl -fs --max-time 5 -o /dev/null http://127.0.0.1:9000/health ;;
    cms) curl -fs --max-time 5 -o /dev/null http://127.0.0.1:3001/cms ;;
    storefront) timeout 8s "${C[@]}" exec -T storefront node -e '
      fetch("http://127.0.0.1:8000/", {signal: AbortSignal.timeout(5000)})
        .then(async r => { if (!r.ok || !(await r.text()).trim()) process.exit(1) })
        .catch(() => process.exit(1))' </dev/null ;; # иначе под timeout команда ждёт терминал и зависает
    *) return 1 ;;
  esac
}
wait_for() {
  local name=$1 end=$((SECONDS+360)) cid image
  # Ограничены и время ожидания, и число запросов.
  for _ in $(seq 1 180); do
    if probe "$name"; then
      cid=$("${C[@]}" ps --status running -q "$name") || return 1
      [ -n "$cid" ] || return 1
      image=$(docker inspect -f '{{.Image}}' "$cid") || return 1
      [[ $image == "${expected[$name]}" ]] || { echo "СТОП. У $name запущен другой образ"; return 1; }
      return 0
    fi
    if (( SECONDS >= end )); then break; fi
    sleep 2
  done
  echo "СТОП. Нет ответа от $name. Откат не подтверждён"
  "${C[@]}" logs --tail 60 "$name" || true
  return 1
}
# Повторная выкладка той же версии — только после новой проверки
echo "RESULT=rollback" > infra/.deploy-state/checked
for s in $SERVICES; do docker tag "${expected[$s]}" "lflame-$s:latest"; done
# Иначе следующая выкладка решит, что новая версия уже собрана
for s in $SERVICES; do rm -f "infra/.deploy-state/$s"; done
for s in $SERVICES; do
  "${C[@]}" up -d --no-build --no-deps "$s"
  wait_for "$s"
done
# В образе витрины лежат страницы дня его сборки: без сброса посетитель видел бы старые цены, наличие и тексты
"${C[@]}" exec -T storefront node -e '
  fetch("http://127.0.0.1:8000/api/revalidate", {
    method: "POST", signal: AbortSignal.timeout(30000),
    headers: { "Content-Type": "application/json", "x-revalidate-secret": process.env.REVALIDATE_SECRET ?? "" },
    body: JSON.stringify({ tags: ["catalog", "menu", "home", "announcement", "settings", "pages", "about", "size-charts", "reviews", "blog"] }),
  }).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))' ||
  { echo "СТОП. Прежняя версия работает, но страницы не обновлены: цены и наличие на витрине могут быть старыми"; exit 1; }
wait_for storefront
echo "Готово. Три сервиса отвечают, образы совпали с меткой $LABEL. Проверьте сайт и админку"
