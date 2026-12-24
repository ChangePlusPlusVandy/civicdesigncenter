#!/usr/bin/env bash
# Puts the game online on a host that bootstrap.sh prepared: asks for the
# settings, writes /opt/citysettlers/.env, starts the containers and checks the
# public address. Run it again to change a setting; Enter keeps what is there.
#
#   sudo bash configure.sh
set -euo pipefail
umask 077
cd "${APP_DIR:-/opt/citysettlers}"
touch .env

# Values are single-quoted, so Compose takes a `$` in a password literally.
get() { sed -n "s/^$1=//p" .env | tail -1 | sed "s/^\([\"']\)\(.*\)\1\$/\2/"; }
put() {
  [[ $2 != *[\'[:space:]]* ]] || { echo "$1 can't hold spaces or quotes" >&2; exit 2; }
  { grep -v "^$1=" .env || true; printf "%s='%s'\n" "$1" "$2"; } >.env.new
  mv .env.new .env
}
# ask NAME "question" [secret]
ask() {
  local value old
  old=$(get "$1")
  read -r ${3:+-s} -p "$2${old:+ [Enter keeps the current one]}: " value
  [ -z "${3:-}" ] || echo
  value=${value:-$old}
  [ -n "$value" ] || { echo "$1 is required" >&2; exit 2; }
  [ "$value" = "$old" ] || put "$1" "$value"
}

ask PUBLIC_URL "Public address, like https://game.example.org"
url=$(get PUBLIC_URL)
[[ $url =~ ^https://[A-Za-z0-9.-]+$ ]] || { echo "Use https:// and a host name only" >&2; exit 2; }
ask TUNNEL_TOKEN "Token of the existing Cloudflare tunnel" secret
ask DATABASE_URL "Neon pooled database URL" secret
ask TEACHER_INVITE_CODE "Code teachers type to create an account"
# Never replaced: a new one signs everyone out and voids every PIN (ARCH-036).
[ -n "$(get SESSION_SECRET)" ] || put SESSION_SECRET "$(openssl rand -hex 32)"
# deploy.sh reads this one, so no quotes.
grep -q '^COMPOSE_FILE=' .env || echo COMPOSE_FILE=compose.tunnel.yml >>.env

compose=$(get COMPOSE_FILE)
[ -f "$compose" ] || curl -fsSL "https://raw.githubusercontent.com/ChangePlusPlusVandy/civicdesigncenter/main/deploy/droplet/$compose" -o "$compose"
docker compose up -d || {
  echo "If the server image is missing, run the Deploy (droplet) workflow on GitHub." >&2
  exit 1
}

echo "Checking $url ..."
for _ in $(seq 1 "${TRIES:-30}"); do
  curl -fsS --max-time 5 "$url/healthz" >/dev/null 2>&1 && { echo "The game is online: $url"; exit 0; }
  sleep 2
done
echo "No answer at $url. The last lines of both containers:" >&2
docker compose logs --tail 20 server tunnel >&2
exit 1
