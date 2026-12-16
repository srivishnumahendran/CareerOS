#!/usr/bin/env bash
# Copy GEMINI_API_KEY from the local .env into /opt/careeros/app.env on the instance, without printing it,
# putting it on a command line, or writing it anywhere else. Then restart the app container.
#   bash deploy/lightsail/set-gemini-key.sh <STATIC_IP> [ssh-key]
set -euo pipefail
IP=${1:?usage: set-gemini-key.sh <static-ip> [ssh-key]}; KEY=${2:-$HOME/.ssh/careeros-lightsail}
cd "$(dirname "$0")/../.."
grep -qE '^GEMINI_API_KEY=.+' .env || { echo "No GEMINI_API_KEY in the local .env." >&2; exit 1; }
grep -E '^GEMINI_API_KEY=' .env | tail -1 | ssh -i "$KEY" "ubuntu@$IP" 'set -e; cd /opt/careeros; umask 077
  IFS= read -r line; [ -f app.env ] || cp app.env.example app.env
  tmp=$(mktemp app.env.XXXXXX); grep -v "^GEMINI_API_KEY=" app.env > "$tmp" || true; printf "%s\n" "$line" >> "$tmp"
  chmod 600 "$tmp"; mv -f "$tmp" app.env; unset line
  if [ -n "$(docker compose ps -q careeros 2>/dev/null)" ]; then docker compose up -d --force-recreate careeros >/dev/null; fi
  echo "GEMINI_API_KEY set in /opt/careeros/app.env (mode $(stat -c %a app.env)); app recreated if it was running."'
