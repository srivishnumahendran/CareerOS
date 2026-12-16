#!/usr/bin/env bash
# On the instance: switch CareerOS to the previous (or a named) image that is still loaded.
#   /opt/careeros/rollback-remote.sh            # previous release from releases.log
#   /opt/careeros/rollback-remote.sh <tag>      # a named tag (docker images careeros)
# Touches only the CareerOS Compose project. A restart ends all temporary sessions.
set -euo pipefail
cd /opt/careeros
CUR=$(grep -E '^CAREEROS_TAG=' .env | cut -d= -f2-)
T=${1:-$(grep -oE 'previous=[0-9a-f]{12}' releases.log | tail -1 | cut -d= -f2)}
[ -n "$T" ] && docker image inspect "careeros:$T" >/dev/null 2>&1 || { echo "Image careeros:${T:-<none>} is not loaded. Available:"; docker images careeros; exit 1; }
touch .maintenance
sed -i "s/^CAREEROS_TAG=.*/CAREEROS_TAG=$T/" .env
echo "$(date -u +%FT%TZ) rollback from=$CUR to=$T" >> releases.log
docker compose up -d
sleep 10; docker compose ps; rm -f .maintenance
echo "Now running careeros:$T (was $CUR)."
