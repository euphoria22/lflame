#!/usr/bin/env bash
# Возврат прежней рабочей версии сайта одной командой, без пересборки (ТЗ, п. 8.1):
#   cd ~/lflame && bash infra/scripts/rollback.sh
# Версию находит сам. Конкретную можно указать меткой, список меток — с параметром --list:
#   bash infra/scripts/rollback.sh before-20261226-143706-a1b2c3d4e5f6
# Меняются только программы. База остаётся текущей: новые заказы, оплаты, клиенты и правки товаров сохраняются,
# из бэкапа ничего не восстанавливается. Если прежняя версия не сможет работать с нынешней базой — остановка до изменений.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
. infra/scripts/lib-env.sh
. infra/scripts/lib-release.sh

started_ok() { # $1 — сервис: отвечает и запущен нужный образ
  run "Запуск: $(name_of "$1")" wait_for "$1" || stop "Нет ответа от $1. Откат не подтверждён"
  [ "$(image_of "$1")" = "${expected[$1]}" ] || stop "У $1 запущен другой образ"
}
list_versions() {
  local l mark
  echo "Сохранённые версии, новые сверху:"
  for l in $(labels); do
    mark=""; if running_is "$l"; then mark=" — работает сейчас"; fi
    if ! label_ok "$l"; then mark=" — неполная, вернуть нельзя"; fi
    echo "  $l$mark"
  done
}
choose() { # последняя рабочая версия, отличная от нынешней
  local l
  # Повторный запуск не должен уводить всё дальше в прошлое
  if [ "$(field "$CHECKED" RESULT)" = rollback ]; then
    l=$(field "$CHECKED" LABEL)
    if [ -n "$l" ] && label_ok "$l"; then
      if running_is "$l" && [ "$(field "$CHECKED" DONE)" = 1 ]; then
        SITE="Сайт работает на прежней версии."
        stop "Откат уже выполнен: работает версия $l. Чтобы вернуться ещё дальше, укажите метку из списка: bash infra/scripts/rollback.sh --list"
      fi
      LABEL=$l; tell "      Прошлый откат не закончен — продолжаем его"; return 0
    fi
  fi
  # Выкладка оборвалась посередине — возвращаемся туда, где были до неё
  l=$(cat "$PENDING" 2>/dev/null) || l=""
  if [ -n "$l" ] && label_ok "$l"; then
    if running_is "$l"; then stop "Последнее обновление остановилось раньше, чем изменило сайт, — возвращать нечего. Чтобы вернуться к более старой версии, укажите метку из списка: bash infra/scripts/rollback.sh --list"; fi
    LABEL=$l; return 0
  fi
  for l in $(labels); do
    if label_ok "$l" && ! running_is "$l"; then LABEL=$l; return 0; fi
  done
  stop "На сервере нет сохранённой прежней версии"
}
check_base() { # сможет ли прежняя версия работать с нынешней базой
  local work=$1 saved=$VERSIONS/$LABEL no problem run_id
  no=$(field "$saved" NO_ROLLBACK)
  [ -z "$no" ] || stop "Вернуть эту версию нельзя: база изменена необратимо. $no"
  postgres || stop "Не работает PostgreSQL"
  db_state lflame_medusa medusa > "$work/medusa" && db_state lflame_payload payload > "$work/payload" || stop "Не удалось прочитать устройство базы"
  if [ -s "$saved.medusa" ] && [ -s "$saved.payload" ]; then
    problem=$(incompatible "$saved.medusa" "$work/medusa"; incompatible "$saved.payload" "$work/payload")
    [ -z "$problem" ] || stop "Прежняя версия не сможет работать с нынешней базой: $(paste -sd';' <<< "$problem")"
    if cmp -s "$saved.medusa" "$work/medusa"; then echo "База Medusa с тех пор не менялась"; return 0; fi
    if grep -Fxq "DB_OK=$(state_id "$work/medusa")" "$saved"; then echo "Работа прежней версии с этой базой проверена при выкладке"; return 0; fi
  fi
  # База менялась, а эту версию с ней ещё не проверяли: пробуем на копии. Рабочую базу не трогаем
  tell "      Эту версию с нынешней базой ещё не проверяли — проверяем на копии"
  run_id=$(basename "$work"); run_id=${run_id##*.}; run_id=${run_id,,}
  COPY=lflame_check_$run_id
  copy_create "$COPY" || stop "Не удалось создать копию базы"
  run "Копия базы" docker exec "$PG" sh -c 'set -o pipefail; pg_dump -U "$1" -Fc lflame_medusa | pg_restore -U "$1" --exit-on-error -d "$2"' sh "$POSTGRES_USER" "$COPY" || stop "Не удалось скопировать базу"
  copy_open "$run_id" || stop "Не удалось создать сеть для проверки"
  sums "$COPY" "$work/medusa" > "$work/before" || stop "Не удалось сверить данные"
  run "Проверка на копии" medusa_migrate "lflame-backend:$LABEL" "$COPY" || stop "Прежняя версия не смогла запуститься с нынешней базой"
  sums "$COPY" "$work/medusa" > "$work/after" || stop "Не удалось сверить данные"
  diff "$work/before" "$work/after" || stop "Прежняя версия изменила бы данные магазина"
  db_state "$COPY" medusa > "$work/after-state" || stop "Не удалось прочитать устройство копии"
  problem=$(incompatible "$work/medusa" "$work/after-state")
  [ -z "$problem" ] || stop "Прежняя версия испортила бы нынешнюю базу: $(paste -sd';' <<< "$problem")"
  copy_close
}
switch() {
  local s print bad
  SITE="Откат не закончен, часть сервисов уже прежняя. Повторите команду; если не поможет — пришлите журнал разработчику."
  # От какой версии отказались: выкладка оборвалась посередине — от той, что выкладывалась, иначе — от работавшей.
  # Код на сервере может быть новее, если последнее обновление остановилось до изменений
  bad=$(cat "$STATE/deployed" 2>/dev/null) || bad=""
  if [ -z "$bad" ] || [ -e "$PENDING" ]; then bad=$(git rev-parse --verify HEAD) || stop "Не удалось прочитать версию кода"; fi
  # Повторная выкладка той же версии — только осознанно (deploy.sh --again) и после новой проверки
  for s in $(field "$CHECKED" CANDIDATE) $(field "$CHECKED" CANDIDATE_CMS); do docker image rm --no-prune "$s" || true; done
  printf 'RESULT=rollback\nLABEL=%s\n' "$LABEL" > "$CHECKED"
  echo "$bad" > "$STATE/rolledback"
  for s in "${SERVICES[@]}"; do
    docker tag "${expected[$s]}" "lflame-$s:latest" || stop "Не удалось подготовить образ $s"
    # Отпечаток той же версии: иначе следующая выкладка решила бы, что новая уже собрана
    print=$(field "$VERSIONS/$LABEL" "PRINT_$s")
    if [ -n "$print" ]; then echo "$print" > "$STATE/$s"; else rm -f "$STATE/$s"; fi
  done
  for s in "${SERVICES[@]}"; do
    "${C[@]}" up -d --no-build --no-deps "$s" || stop "Не запустилась прежняя версия $s"
    started_ok "$s"
    tell "      $(name_of "$s"): работает прежняя версия"
  done
}
refresh() {
  local s
  # В образе витрины лежат страницы дня его сборки: без сброса посетитель видел бы старые цены, наличие и тексты
  timeout 60s "${C[@]}" exec -T storefront node -e '
    fetch("http://127.0.0.1:8000/api/revalidate", {
      method: "POST", signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json", "x-revalidate-secret": process.env.REVALIDATE_SECRET ?? "" },
      body: JSON.stringify({ tags: ["catalog", "menu", "home", "announcement", "settings", "pages", "about", "size-charts", "reviews", "blog"] }),
    }).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))' </dev/null ||
    { SITE="Повторите команду."; stop "Прежняя версия работает, но страницы не обновлены: цены и наличие на витрине могут быть старыми"; }
  for s in "${SERVICES[@]}"; do started_ok "$s"; done
}

main() {
  local s
  declare -gA expected
  LABEL="${1:-}"; WORK=""
  BEGAN=$(date +%s)
  exec 3>&1 </dev/null
  if [ "$LABEL" = --list ]; then list_versions; return 0; fi
  lock
  open_log rollback
  SITE="Сайт не изменён."
  [ -f infra/.env ] || stop "Нет infra/.env"
  load_env infra/.env

  step "[1/4] Поиск прежней версии"
  if [ -z "$LABEL" ]; then choose; fi
  [[ $LABEL =~ $LABEL_RE ]] || stop "Неверная метка. Список меток: bash infra/scripts/rollback.sh --list"
  label_ok "$LABEL" || stop "Версия $LABEL сохранена не полностью или изменена, вернуть её нельзя"
  for s in "${SERVICES[@]}"; do expected[$s]=$(image_id "lflame-$s:$LABEL"); done
  tell "      Возвращаем $LABEL"
  passed
  step "[2/4] Совместимость с базой"
  WORK=$(mktemp -d --tmpdir 'lflame-back.XXXXXXXXXXXX')
  trap 'kill "$BEAT" 2>/dev/null || true; copy_close; rm -rf -- "${WORK:?}"' EXIT
  check_base "$WORK"; passed
  step "[3/4] Возврат прежней версии"; switch; passed
  step "[4/4] Проверка работоспособности"; refresh
  rm -f "$PENDING"
  echo "DONE=1" >> "$CHECKED"
  passed
  tell ""
  tell "Готово. Сайт работает на прежней версии $LABEL."
  tell "Заказы, оплаты, клиенты и товары на месте: база осталась текущей."
  tell "Время отката — $(spent $(($(date +%s) - BEGAN)))."
}
main "$@"; exit
