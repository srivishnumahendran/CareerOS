#!/usr/bin/env bash
# Remove the /careeros route: restore TraceLens's original Caddyfile, restart Caddy (~1 s), verify TraceLens.
# Optionally also stop CareerOS. Never touches the TraceLens app container, .env, compose.yaml or images.
#   bash deploy/shared-tracelens/rollback-route.sh <TRACELENS_STATIC_IP> [--stop-careeros] [ssh-key]
set -euo pipefail
IP=${1:?usage: rollback-route.sh <static-ip> [--stop-careeros] [ssh-key]}
STOP=${2:-}; KEY=${3:-$HOME/.ssh/tracelens-lightsail}
[ "$STOP" = --stop-careeros ] || [ -z "$STOP" ] || { KEY=$STOP; STOP=; }
ssh -i "$KEY" -o ConnectTimeout=15 "ubuntu@$IP" "IP=$IP STOP=$STOP bash -s" <<'REMOTE'
set -euo pipefail
cd /opt/tracelens
[ -f Caddyfile.before-careeros ] || { echo "No backup Caddyfile.before-careeros: nothing to roll back." >&2; exit 1; }
touch .maintenance
cat Caddyfile.before-careeros > Caddyfile
docker compose restart caddy >/dev/null
check() { curl -sS --max-time 15 --connect-to "$IP:443:127.0.0.1:443" -o /dev/null -w '%{http_code}' "https://$IP$1" 2>/dev/null || echo 000; }
for i in $(seq 1 20); do [ "$(check /api/ready)" = 200 ] && break; sleep 1; done
echo "TraceLens / $(check /), /api/ready $(check /api/ready); /careeros/ now $(check /careeros/)"
rm -f .maintenance
echo "$(date -u +%FT%TZ) careeros route removed" >> releases.log
if [ "$STOP" = --stop-careeros ] && [ -d /opt/careeros ]; then (cd /opt/careeros && docker compose stop); sudo rm -f /etc/cron.d/careeros-healthwatch; echo "CareerOS stopped."; fi
REMOTE
