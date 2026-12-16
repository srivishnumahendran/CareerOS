#!/usr/bin/env bash
# Ship the verified CareerOS release to its Lightsail instance and start it. From the project root:
#   bash scripts/verify_docker.sh                          # builds, verifies, writes outputs/release/
#   bash deploy/lightsail/ship-image.sh <STATIC_IP> [ssh-private-key]
# No registry: the `docker save` archive is copied over SSH, its SHA-256 is checked on both ends, and the
# loaded image ID must equal the verified one. The previous image is kept for rollback.sh.
set -euo pipefail
IP=${1:?usage: ship-image.sh <static-ip> [ssh-key]}
KEY=${2:-$HOME/.ssh/careeros-lightsail}
HOST=ubuntu@$IP
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 "$HOST")
cd "$(dirname "$0")/../.."
command -v docker >/dev/null || export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"

IMAGE_INPUTS=(Dockerfile .dockerignore package.json package-lock.json index.html vite.config.ts tsconfig.json server.ts src data evaluation)
[ -z "$(git status --porcelain -- "${IMAGE_INPUTS[@]}")" ] || { echo "Uncommitted image inputs; commit and run scripts/verify_docker.sh again." >&2; exit 1; }
REL=outputs/release
TAG=${RELEASE:-$(ls -t "$REL"/careeros-*.json 2>/dev/null | head -1 | sed -E 's#.*/careeros-([0-9a-f]{12})\.json#\1#')}
[ -n "$TAG" ] && [ -f "$REL/careeros-$TAG.tar.gz" ] || { echo "No verified release. Run scripts/verify_docker.sh first." >&2; exit 1; }
BUILT_FROM=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['revision'])" "$REL/careeros-$TAG.json")
git diff --quiet "$BUILT_FROM" HEAD -- "${IMAGE_INPUTS[@]}" || { echo "Image inputs changed since $TAG was verified; verify again." >&2; exit 1; }
(cd "$REL" && shasum -a 256 -c "careeros-$TAG.tar.gz.sha256" >/dev/null) || { echo "Local archive checksum mismatch" >&2; exit 1; }
SHA=$(cut -d' ' -f1 "$REL/careeros-$TAG.tar.gz.sha256")
IMAGE_ID=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['image_id'])" "$REL/careeros-$TAG.json")
echo "Release careeros:$TAG  revision $BUILT_FROM  image $IMAGE_ID"

if ! "${SSH[@]}" "docker image inspect careeros:$TAG --format '{{.Id}}'" 2>/dev/null | grep -qx "$IMAGE_ID"; then
  scp -q -i "$KEY" "$REL/careeros-$TAG.tar.gz" "$HOST:/tmp/careeros-$TAG.tar.gz"
  "${SSH[@]}" "echo '$SHA  /tmp/careeros-$TAG.tar.gz' | sha256sum -c --quiet && gunzip -c /tmp/careeros-$TAG.tar.gz | docker load >/dev/null && rm /tmp/careeros-$TAG.tar.gz"
fi
[ "$("${SSH[@]}" "docker image inspect careeros:$TAG --format '{{.Id}}'")" = "$IMAGE_ID" ] || { echo "Image ID mismatch after load" >&2; exit 1; }
echo "Remote image ID matches the verified image."

scp -q -i "$KEY" deploy/lightsail/compose.yaml deploy/lightsail/Caddyfile deploy/lightsail/env.example deploy/lightsail/app.env.example \
  deploy/lightsail/healthwatch.sh deploy/lightsail/heartbeat.sh deploy/lightsail/rollback-remote.sh "$HOST:/opt/careeros/"
"${SSH[@]}" "TAG=$TAG IP=$IP REV=$BUILT_FROM bash -s" <<'REMOTE'
set -euo pipefail
cd /opt/careeros
[ -f .env ] || cp env.example .env
[ -f app.env ] || cp app.env.example app.env
chmod 600 .env app.env; chmod 755 healthwatch.sh heartbeat.sh rollback-remote.sh
grep -qE '^GEMINI_API_KEY=.+' app.env || echo "WARNING: GEMINI_API_KEY is empty in app.env; AI features will report 'not configured'. Run set-gemini-key.sh." >&2
PREVIOUS=$(grep -E '^CAREEROS_TAG=' .env | cut -d= -f2- || true); [ "$PREVIOUS" = REPLACE_WITH_TAG ] && PREVIOUS=
touch .maintenance
sed -i "s/^CAREEROS_TAG=.*/CAREEROS_TAG=$TAG/" .env
sed -i "s/^CAREEROS_SITE_ADDRESS=REPLACE_WITH_STATIC_IP$/CAREEROS_SITE_ADDRESS=$IP/" .env
echo "*/5 * * * * ubuntu /opt/careeros/healthwatch.sh" | sudo tee /etc/cron.d/careeros-healthwatch >/dev/null
echo "$(date -u +%FT%TZ) previous=${PREVIOUS:-none} new=$TAG revision=$REV" | tee -a releases.log
docker compose up -d
for i in $(seq 1 30); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q careeros)")" = healthy ] && break
  sleep 2
  if [ $i = 30 ]; then
    echo "careeros:$TAG did not become healthy." >&2
    [ -n "$PREVIOUS" ] && { sed -i "s/^CAREEROS_TAG=.*/CAREEROS_TAG=$PREVIOUS/" .env; docker compose up -d; echo "Rolled back to $PREVIOUS." >&2; }
    rm -f .maintenance; exit 1
  fi
done
rm -f .maintenance
# Keep the running and the previous image; remove older CareerOS images only.
docker images careeros --format '{{.Tag}}' | grep -vxE "$TAG|${PREVIOUS:-none}" | xargs -r -I{} docker rmi careeros:{} >/dev/null || true
docker compose ps
REMOTE
