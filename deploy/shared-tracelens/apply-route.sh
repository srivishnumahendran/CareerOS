#!/usr/bin/env bash
# The ONE shared change: add the /careeros route to TraceLens's Caddyfile, with a backup and automatic restore.
#   bash deploy/shared-tracelens/apply-route.sh <TRACELENS_STATIC_IP> [ssh-key]
# Steps (all on the instance):
#   1. Refuse unless /opt/tracelens/Caddyfile has the exact expected hash (unmodified TraceLens release).
#   2. Back it up to Caddyfile.before-careeros (kept) and write the patched file next to it.
#   3. Validate the patched file with the same Caddy image TraceLens runs. Stop here if invalid.
#   4. Hold TraceLens's watchdog (.maintenance), write the file IN PLACE (bind mount), restart Caddy (~1 s).
#      TraceLens's Caddy runs with `admin off`, so a reload is not possible; certificates persist in caddy_data.
#   5. Verify TraceLens (/ and /api/ready, real certificate) and CareerOS (/careeros/api/ready).
#      If TraceLens fails, restore the backup, restart Caddy and verify again.
set -euo pipefail
IP=${1:?usage: apply-route.sh <static-ip> [ssh-key]}
KEY=${2:-$HOME/.ssh/tracelens-lightsail}
cd "$(dirname "$0")"
scp -q -i "$KEY" patch_tracelens_caddyfile.py "ubuntu@$IP:/tmp/patch_tracelens_caddyfile.py"
ssh -i "$KEY" -o ConnectTimeout=15 "ubuntu@$IP" "IP=$IP bash -s" <<'REMOTE'
set -euo pipefail
cd /opt/tracelens
check() {  # check <path> -> HTTP code over real HTTPS with full certificate validation
  curl -sS --max-time 15 --connect-to "$IP:443:127.0.0.1:443" -o /dev/null -w '%{http_code}' "https://$IP$1" 2>/dev/null || echo 000
}
before_root=$(check /); before_ready=$(check /api/ready)
echo "before: TraceLens / $before_root, /api/ready $before_ready"
[ "$before_root" = 200 ] && [ "$before_ready" = 200 ] || { echo "TraceLens is not healthy now; not changing anything." >&2; exit 1; }
[ -f Caddyfile.before-careeros ] || cp -p Caddyfile Caddyfile.before-careeros
python3 /tmp/patch_tracelens_caddyfile.py Caddyfile.before-careeros Caddyfile.with-careeros
SITE=$(grep -E '^TRACELENS_SITE_ADDRESS=' .env | cut -d= -f2-)
docker run --rm -e TRACELENS_SITE_ADDRESS="$SITE" -e TRACELENS_ACME_CA=https://acme-v02.api.letsencrypt.org/directory \
  -v "$PWD/Caddyfile.with-careeros:/etc/caddy/Caddyfile:ro" caddy:2.11.9-alpine caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
  || { echo "Patched Caddyfile is INVALID; production unchanged." >&2; exit 1; }
echo "patched Caddyfile validated"
touch .maintenance
restore() {
  echo "Restoring the previous Caddyfile." >&2
  cat Caddyfile.before-careeros > Caddyfile; docker compose restart caddy >/dev/null; sleep 5
  echo "after restore: TraceLens / $(check /), /api/ready $(check /api/ready)" >&2
  rm -f .maintenance
}
cat Caddyfile.with-careeros > Caddyfile
docker compose restart caddy >/dev/null
for i in $(seq 1 20); do [ "$(check /api/ready)" = 200 ] && break; sleep 1; done
after_root=$(check /); after_ready=$(check /api/ready); cos=$(check /careeros/api/ready)
echo "after: TraceLens / $after_root, /api/ready $after_ready; CareerOS /careeros/api/ready $cos"
if [ "$after_root" != 200 ] || [ "$after_ready" != 200 ]; then restore; exit 1; fi
rm -f .maintenance
echo "$(date -u +%FT%TZ) careeros route applied (backup: Caddyfile.before-careeros)" >> releases.log
REMOTE
