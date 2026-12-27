#!/usr/bin/env bash
# Осмотр рабочего сервера перед выкладкой (ТЗ, п. 8.1, 8.5). Только чтение: код, база, контейнеры и бэкапы не меняются.
# Запуск на сервере, без обновления кода сайта:
#   cd ~/lflame && git fetch -q origin chore/server-precheck && bash <(git show FETCH_HEAD:infra/scripts/server-precheck.sh)
# Ключи, пароли и данные покупателей не выводятся.
set -u
cd ~/lflame || exit 1
. infra/scripts/lib-env.sh; load_env infra/.env
C=(docker compose -f infra/docker-compose.prod.yml --env-file infra/.env)
bad=0
ok() { echo "  ок    $1"; }
no() { echo "  ВНИМАНИЕ  $1"; bad=$((bad+1)); }
db() { "${C[@]}" exec -T -e PGOPTIONS='-c default_transaction_read_only=on' postgres psql -X -U "$POSTGRES_USER" -d "$1" -Atc "$2" </dev/null; }

echo "== Код на диске"
echo "  $(git log -1 --format='%h от %cd' --date=format:%d.%m.%Y), ветка $(git branch --show-current)"
echo "  в GitHub main: $(timeout 30 git ls-remote origin refs/heads/main 2>/dev/null </dev/null | cut -c1-7)"
if [ -z "$(git status --porcelain --untracked-files=no)" ]; then ok "правок мимо GitHub нет"; else no "есть правки файлов:"; git status --porcelain --untracked-files=no; fi

echo "== Какая версия работает"
print_of() { # отпечаток сборки, как в deploy.sh. $1 — сервис, $2 — коммит
  { git rev-parse "$2:apps/$1" "$2:infra/docker" "$2:package.json" "$2:package-lock.json" "$2:turbo.json"
    case $1 in
      cms) grep -E '^(CMS_DOMAIN|POSTGRES_USER|POSTGRES_PASSWORD|PAYLOAD_SECRET)=' infra/.env ;;
      storefront) grep -E '^(SITE_DOMAIN|CMS_DOMAIN|MEDUSA_PUBLISHABLE_KEY|YM_ID|IMAGES_CDN_URL|INDEXING)=' infra/.env ;;
    esac; } 2>/dev/null | sha256sum | cut -c1-16
}
for s in backend cms storefront; do
  saved=$(cat "infra/.deploy-state/$s" 2>/dev/null); found=""
  if [ -n "$saved" ]; then for c in $(git rev-list -n 150 HEAD); do if [ "$(print_of "$s" "$c")" = "$saved" ]; then found=$(git log -1 --format=%h "$c"); break; fi; done; fi
  cid=$("${C[@]}" ps -q "$s" </dev/null); run=$(docker inspect -f '{{.Image}}' "$cid" 2>/dev/null); last=$(docker image inspect -f '{{.Id}}' "lflame-$s:latest" 2>/dev/null)
  echo "  $s: собран $(docker image inspect -f '{{.Created}}' "$run" 2>/dev/null | cut -c1-16), код как в ${found:-«не определён»}, образ ${run:7:12}"
  if [ -n "$run" ] && [ "$run" = "$last" ]; then ok "$s: работает последний собранный образ"; else no "$s: работающий образ отличается от последнего собранного"; fi
  [ -n "$found" ] || no "$s: версию работающего кода определить не удалось"
done
echo "  итог прошлой проверки: $(sed -n 's/^RESULT=//p' infra/.deploy-state/checked 2>/dev/null | grep . || echo нет)"

echo "== Сервисы и сайт"
"${C[@]}" ps --format '  {{.Service}}: {{.Status}}' </dev/null
for s in postgres redis backend cms storefront caddy; do [ -n "$("${C[@]}" ps "$s" --status running -q </dev/null)" ] || no "не работает $s"; done
for u in "https://$SITE_DOMAIN/" http://127.0.0.1:9000/health http://127.0.0.1:3001/cms; do
  code=$(curl -s -L -m 30 -o /dev/null -w '%{http_code}' "$u"); if [ "$code" = 200 ]; then ok "$u отвечает"; else no "$u — код $code"; fi
done

echo "== Сервер"
free=$(df --output=avail -BG . | tail -1 | tr -dc 0-9)
if [ "$free" -ge 15 ]; then ok "свободно на диске $free ГБ"; else no "свободно на диске $free ГБ, нужно не меньше 15"; fi
echo "  память: $(free -m | awk '/^Mem/ {printf "всего %s МБ, доступно %s МБ, ", $2, $7} /^Swap/ {printf "подкачка %s МБ", $2}'); ядер $(nproc)"
docker system df --format '  {{.Type}}: {{.Size}}, можно освободить {{.Reclaimable}}'
echo "  Docker $(docker version -f '{{.Server.Version}}'), Compose $(docker compose version --short), Bash ${BASH_VERSION%%(*}"
for t in flock timeout gpg rclone curl git; do command -v "$t" >/dev/null || no "нет программы $t"; done
echo "  расписание: $(crontab -l 2>/dev/null | grep -v '^#' | grep -oE 'infra/scripts/[a-z-]+\.sh' | sort | uniq -c | awk '{print $2" ×"$1}' | paste -sd' ')"

echo "== База (только чтение)"
echo "  размер: Medusa $(db lflame_medusa "select pg_size_pretty(pg_database_size('lflame_medusa'))"), CMS $(db lflame_medusa "select pg_size_pretty(pg_database_size('lflame_payload'))")"
echo "  товаров $(db lflame_medusa 'select count(*) from product where deleted_at is null'), заказов $(db lflame_medusa 'select count(*) from "order"'), клиентов $(db lflame_medusa 'select count(*) from customer')"
if [ "$(db lflame_medusa 'select rolcreatedb or rolsuper from pg_roles where rolname = current_user')" = t ]; then ok "временную базу для проверки создать можно"; else no "у учётной записи нет права создать временную базу"; fi
if [ "$(db lflame_medusa "select count(*) from pg_tables where tablename like 'product_text_%'")" = 0 ]; then ok "таблиц истории ещё нет, как и ожидается"; else no "таблицы истории уже есть"; fi
if [ "$(db lflame_medusa "select count(*) from script_migrations where script_name like 'product-text-history%'")" = 0 ]; then ok "скрипт истории ещё не выполнялся"; else no "скрипт истории уже отмечен как выполненный"; fi
echo "  разовые скрипты: всего $(db lflame_medusa 'select count(*) from script_migrations'), последний $(db lflame_medusa 'select script_name from script_migrations order by id desc limit 1')"
extra=$(db lflame_medusa "select string_agg(datname, ' ') from pg_database where datname like 'lflame_check_%'"); [ -z "$extra" ] || no "остались временные базы: $extra"

echo "== Бэкапы"
for k in BACKUP_PASSPHRASE REVALIDATE_SECRET MEDUSA_PUBLISHABLE_KEY; do if [ -n "${!k:-}" ]; then ok "$k задан"; else no "$k не задан"; fi; done
setup_backup_remote
f=$(ls -t infra/backups/lflame-*.gpg 2>/dev/null | head -1)
if [ -n "$f" ]; then
  echo "  последний на сервере: $(basename "$f"), $(du -h "$f" | cut -f1), $(( ($(date +%s) - $(stat -c %Y "$f")) / 3600 )) ч назад"
  # Пароль передаём через отдельный поток, расшифрованное не сохраняем: читаем только имена файлов
  if gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 -d "$f" 3<<<"$BACKUP_PASSPHRASE" 2>/dev/null | tar -tzf - 2>/dev/null | grep -c '\.dump$' | grep -qx 2; then ok "открывается паролем с сервера, обе базы внутри"; else no "последний бэкап не открывается или в нём нет двух баз"; fi
else no "на сервере нет бэкапов"; fi
if [ -n "${BACKUP_REMOTE:-}" ]; then
  r=$(timeout 90 rclone lsf --files-only --format tsp --separator ' ' "$BACKUP_REMOTE/" 2>/dev/null </dev/null | grep 'lflame-.*gpg' | sort | tail -1)
  if [ -n "$r" ]; then ok "в хранилище последний: $r"; if [ -n "$f" ] && [[ $r == *"$(basename "$f")"* ]]; then ok "совпадает с последним на сервере"; else no "последний бэкап сервера и хранилища различаются"; fi; else no "хранилище бэкапов не отвечает или пустое"; fi
else no "BACKUP_REMOTE не задан: проверка перед выкладкой остановится"; fi
echo; if [ "$bad" = 0 ]; then echo "ИТОГ: замечаний нет"; else echo "ИТОГ: замечаний $bad"; fi
