#!/usr/bin/env bash
# Откат сайта на прежнюю версию без пересборки (docs/deploy-history-2026-12.md). Базу не трогает: заказы и правки остаются.
#   bash infra/scripts/rollback.sh                  — показать метки
#   bash infra/scripts/rollback.sh before-20261227-0530
set -euo pipefail
cd "$(dirname "$0")/../.."
C="docker compose -f infra/docker-compose.prod.yml --env-file infra/.env"
LABEL="${1:-}"
if [ -z "$LABEL" ]; then echo "Метки прежних версий:"; docker images lflame-backend --format '{{.Tag}}' | grep '^before-' || echo "нет"; exit 1; fi
SERVICES="backend cms storefront"
for s in $SERVICES; do docker image inspect "lflame-$s:$LABEL" >/dev/null 2>&1 || { echo "Нет версии $LABEL для $s. Ничего не изменено"; exit 1; }; done
wait_for() { for _ in $(seq 1 180); do curl -fs -o /dev/null "$1" && return 0; sleep 2; done; echo "Не отвечает: $2"; $C logs --tail 60 "$2"; exit 1; }
for s in $SERVICES; do docker tag "lflame-$s:$LABEL" "lflame-$s:latest"; done
# Иначе следующая выкладка решит, что новая версия уже собрана
for s in $SERVICES; do rm -f "infra/.deploy-state/$s"; done
$C up -d --no-build --no-deps backend; wait_for http://127.0.0.1:9000/health backend
$C up -d --no-build --no-deps cms; wait_for http://127.0.0.1:3001/cms cms
$C up -d --no-build --no-deps storefront
echo "Готово: работает версия $LABEL. Проверьте сайт и админку"
