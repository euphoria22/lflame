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
damaged() { # $1 — метка. Более старую версию сам не выбираю: в ней нет последних исправлений, решать это не скрипту
  stop "Прежняя версия $1 повреждена: нет её образов или они изменены. Более старую версию можно вернуть только по метке. Список: bash infra/scripts/rollback.sh --list"
}
choose() { # последняя рабочая версия, отличная от нынешней
  local l
  # Повторный запуск не должен уводить всё дальше в прошлое
  if [ "$(field "$CHECKED" RESULT)" = rollback ]; then
    l=$(field "$CHECKED" LABEL)
    if [ -n "$l" ]; then
      label_ok "$l" || damaged "$l"
      if running_is "$l" && [ "$(field "$CHECKED" DONE)" = 1 ]; then
        SITE="Сайт работает на прежней версии."
        stop "Откат уже выполнен: работает версия $l. Чтобы вернуться ещё дальше, укажите метку из списка: bash infra/scripts/rollback.sh --list"
      fi
      LABEL=$l; tell "      Прошлый откат не закончен — продолжаем его"; return 0
    fi
  fi
  # Выкладка оборвалась посередине — возвращаемся туда, где были до неё
  l=$(cat "$PENDING" 2>/dev/null) || l=""
  if [ -n "$l" ]; then
    label_ok "$l" || damaged "$l"
    if running_is "$l"; then stop "Последнее обновление остановилось раньше, чем изменило сайт, — возвращать нечего. Чтобы вернуться к более старой версии, укажите метку из списка: bash infra/scripts/rollback.sh --list"; fi
    LABEL=$l; return 0
  fi
  for l in $(labels); do
    label_ok "$l" || damaged "$l"
    if ! running_is "$l"; then LABEL=$l; return 0; fi
  done
  stop "На сервере нет сохранённой прежней версии"
}
copy_live() { # $1 — рабочая база, $2 — имя копии. Рабочую базу не трогаем
  copy_create "$2" || stop "Не удалось создать копию базы"
  run "Копия базы" docker exec "$PG" sh -c 'set -o pipefail; pg_dump -U "$1" -Fc "$2" | pg_restore -U "$1" --exit-on-error -d "$3"' sh "$POSTGRES_USER" "$1" "$2" || stop "Не удалось скопировать базу"
}
known() { # $1 — medusa | payload, $2 — поле итога проверки: работала ли прежняя версия с нынешней базой
  if cmp -s "$VERSIONS/$LABEL.$1" "$WORK/$1"; then echo "База $1 с тех пор не менялась"; return 0; fi
  [ -s "$VERSIONS/$LABEL.$1" ] && grep -Fxq "$2=$(state_id "$WORK/$1")" "$VERSIONS/$LABEL"
}
check_base() { # сможет ли прежняя версия работать с нынешними базами. Medusa и CMS проверяются отдельно
  local saved=$VERSIONS/$LABEL no problem="" id copy todo=()
  no=$(field "$saved" NO_ROLLBACK)
  [ -z "$no" ] || stop "Вернуть эту версию нельзя: база изменена необратимо. $no"
  postgres || stop "Не работает PostgreSQL"
  db_state lflame_medusa medusa > "$WORK/medusa" && db_state lflame_payload payload > "$WORK/payload" || stop "Не удалось прочитать устройство базы"
  if [ -s "$saved.medusa" ] && [ -s "$saved.payload" ]; then
    problem=$(incompatible "$saved.medusa" "$WORK/medusa"; incompatible "$saved.payload" "$WORK/payload")
    [ -z "$problem" ] || stop "Прежняя версия не сможет работать с нынешней базой: $(paste -sd';' <<< "$problem")"
  fi
  known medusa DB_OK || todo+=(medusa)
  known payload CMS_OK || todo+=(cms)
  (( ${#todo[@]} )) || return 0
  # База менялась, а эту версию с ней ещё не проверяли: пробуем на копии
  tell "      Эту версию с нынешней базой ещё не проверяли — проверяем на копии"
  id=${WORK##*.}; id=${id,,}
  copy_open "$id" || stop "Не удалось создать сеть для проверки"
  if [[ " ${todo[*]} " == *" medusa "* ]]; then
    copy=lflame_check_$id
    copy_live lflame_medusa "$copy"
    sums "$copy" "$WORK/medusa" > "$WORK/before" || stop "Не удалось сверить данные"
    run "Проверка на копии: Medusa" medusa_migrate "lflame-backend:$LABEL" "$copy" || stop "Прежняя версия не смогла запуститься с нынешней базой"
    sums "$copy" "$WORK/medusa" > "$WORK/after" || stop "Не удалось сверить данные"
    diff "$WORK/before" "$WORK/after" || stop "Прежняя версия изменила бы данные магазина"
    db_state "$copy" medusa > "$WORK/medusa-after" || stop "Не удалось прочитать устройство копии"
    problem+=$(incompatible "$WORK/medusa" "$WORK/medusa-after")
  fi
  if [[ " ${todo[*]} " == *" cms "* ]]; then
    copy=lflame_check_cms_$id
    copy_live lflame_payload "$copy"
    rows_cms "$copy" > "$WORK/rows0" || stop "Не удалось прочитать таблицы CMS"
    run "Проверка на копии: CMS" cms_start "lflame-cms:$LABEL" "$copy" || stop "Прежняя CMS не смогла запуститься с нынешней базой"
    rows_cms "$copy" > "$WORK/rows1" || stop "Не удалось прочитать таблицы CMS"
    [ -z "$(fewer_rows "$WORK/rows0" "$WORK/rows1")" ] || stop "Прежняя CMS удалила бы данные"
    db_state "$copy" payload > "$WORK/payload-after" || stop "Не удалось прочитать устройство копии"
    problem+=$(incompatible "$WORK/payload" "$WORK/payload-after")
  fi
  [ -z "$problem" ] || stop "Прежняя версия испортила бы нынешнюю базу: $(paste -sd';' <<< "$problem")"
  copy_close
}
switch() {
  local s print bad
  SITE="Откат не закончен, часть сервисов уже прежняя. Повторите команду; если не поможет — пришлите журнал разработчику."
  # От какой версии отказались: выкладка оборвалась посередине — от той, что выкладывалась, иначе — от работавшей.
  # Код на сервере может быть новее, если последнее обновление остановилось до изменений
  # Продолжаем оборванный откат — запись уже есть
  if [ "$(field "$CHECKED" RESULT)" = rollback ] && [ "$(field "$CHECKED" DONE)" != 1 ]; then bad=$(cat "$STATE/rolledback" 2>/dev/null) || bad=""
  else
    bad=$(cat "$STATE/deployed" 2>/dev/null) || bad=""
    if [ -e "$PENDING" ]; then bad=""; fi
  fi
  if [ -z "$bad" ]; then bad=$(git rev-parse --verify HEAD) || stop "Не удалось прочитать версию кода"; fi
  # Повторная выкладка той же версии — только осознанно (deploy.sh --again) и после новой проверки
  for s in $(field "$CHECKED" CANDIDATE) $(field "$CHECKED" CANDIDATE_CMS); do docker image rm --no-prune "$s" || true; done
  printf 'RESULT=rollback\nLABEL=%s\n' "$LABEL" > "$CHECKED"
  echo "$bad" > "$STATE/rolledback"
  # Оборвётся откат — и он сам, и следующая выкладка будут знать, к какой версии возвращались
  echo "$LABEL" > "$PENDING"; touch "$TOUCHED"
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
  SITE="Прежняя версия запущена. Повторите команду; если не поможет — пришлите журнал разработчику."
  site_opens || stop "Сайт не открывается через веб-сервер: страница $PAGE. Откат не подтверждён"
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
  check_base; passed
  step "[3/4] Возврат прежней версии"; switch; passed
  step "[4/4] Проверка работоспособности"; refresh
  rm -f "$PENDING" "$TOUCHED" "$BACKUP"
  echo "DONE=1" >> "$CHECKED"
  passed
  tell ""
  tell "Готово. Сайт работает на прежней версии $LABEL."
  tell "Заказы, оплаты, клиенты и товары на месте: база осталась текущей."
  tell "Время отката — $(spent $(($(date +%s) - BEGAN)))."
}
main "$@"; exit
