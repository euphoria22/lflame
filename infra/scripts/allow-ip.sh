#!/usr/bin/env bash
# Открыть CMS (cms.laflamme.ru) для своего компьютера: CMS пускает только адреса из ADMIN_ALLOW_IPS,
# а домашний и мобильный интернет время от времени меняют адрес. Запуск из папки проекта на сервере:
#   bash infra/scripts/allow-ip.sh               — добавить адрес, с которого вы сейчас подключены по SSH
#   bash infra/scripts/allow-ip.sh 1.2.3.4       — добавить указанный адрес (или сеть 1.2.3.0/24)
#   bash infra/scripts/allow-ip.sh --list        — показать разрешённые адреса
#   bash infra/scripts/allow-ip.sh --remove 1.2.3.4
set -euo pipefail
cd "$(dirname "$0")/../.."
ENV=infra/.env
COMPOSE="docker compose -f infra/docker-compose.prod.yml --env-file $ENV"
[ -f "$ENV" ] || { echo "Нет файла $ENV — запускайте из папки проекта на сервере"; exit 1; }

current() { grep -E '^ADMIN_ALLOW_IPS=' "$ENV" | tail -1 | cut -d= -f2- | tr -d '"' | tr -d "'"; }
valid() { [[ "$1" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}(/[0-9]{1,2})?$ || "$1" =~ ^[0-9a-fA-F:]+(/[0-9]{1,3})?$ && "$1" == *:* ]]; }
save() {
  local list="$1" tmp
  tmp="$(mktemp)"
  L="$list" awk 'BEGIN{done=0; v=ENVIRON["L"]} /^ADMIN_ALLOW_IPS=/ {print "ADMIN_ALLOW_IPS=\"" v "\""; done=1; next} {print} END{if(!done) print "ADMIN_ALLOW_IPS=\"" v "\""}' "$ENV" > "$tmp"
  cat "$tmp" > "$ENV"; rm -f "$tmp"
  # Новый список применяется пересозданием веб-сервера (несколько секунд, сайт не прерывается надолго)
  $COMPOSE up -d caddy >/dev/null
  echo "Разрешённые адреса: $list"
}

case "${1:-}" in
  --list)
    echo "Разрешённые адреса: $(current)"; exit 0 ;;
  --remove)
    IP="${2:?Укажите адрес, который убрать}"
    LIST="$(for x in $(current); do [ "$x" != "$IP" ] && printf '%s ' "$x"; done)"
    LIST="${LIST% }"
    [ -n "$LIST" ] || LIST="127.0.0.1"
    save "$LIST"; exit 0 ;;
esac

IP="${1:-}"
if [ -z "$IP" ]; then
  IP="$(echo "${SSH_CLIENT:-}" | awk '{print $1}')"
  [ -n "$IP" ] || { echo "Не удалось узнать ваш адрес. Узнайте его на 2ip.ru и запустите: bash infra/scripts/allow-ip.sh ВАШ.АДРЕС"; exit 1; }
  echo "Ваш адрес сейчас: $IP"
fi
valid "$IP" || { echo "Это не похоже на IP-адрес: $IP"; exit 1; }

LIST="$(current)"
for x in $LIST; do
  if [ "$x" = "$IP" ]; then echo "Адрес $IP уже разрешён. Разрешённые: $LIST"; exit 0; fi
done
save "$(echo "$LIST $IP" | xargs)"
echo "Готово. Откройте https://${CMS_DOMAIN:-cms.laflamme.ru}/admin"
echo "Если в браузере включён VPN, выключите его: CMS видит адрес VPN, а не ваш."
