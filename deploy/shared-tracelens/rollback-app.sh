#!/usr/bin/env bash
# On the instance: switch CareerOS to the previous (or a named) loaded image. Touches only /opt/careeros.
#   /opt/careeros/rollback-app.sh [tag]
set -euo pipefail
cd /opt/careeros
CUR=$(grep -E '^CAREEROS_TAG=' .env | cut -d= -f2-)
T=${1:-$(grep -oE 'previous=[0-9a-f]{12}-careeros' releases.log | tail -1 | cut -d= -f2)}
[ -n "$T" ] && docker image inspect "careeros:$T" >/dev/null 2>&1 || { echo "careeros:${T:-<none>} is not loaded:"; docker images careeros; exit 1; }
sed -i "s/^CAREEROS_TAG=.*/CAREEROS_TAG=$T/" .env
echo "$(date -u +%FT%TZ) rollback from=$CUR to=$T" >> releases.log
docker compose up -d && sleep 10 && docker compose ps
