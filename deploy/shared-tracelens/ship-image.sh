#!/usr/bin/env bash
# Ship a verified /careeros release to the SHARED TraceLens instance (separate project in /opt/careeros).
#   BASE_PATH=/careeros bash scripts/verify_docker.sh
#   bash deploy/shared-tracelens/ship-image.sh <TRACELENS_STATIC_IP> [ssh-key]
# Touches only /opt/careeros and the careeros Compose project. Never TraceLens's files, containers or images.
set -euo pipefail
IP=${1:?usage: ship-image.sh <static-ip> [ssh-key]}
KEY=${2:-$HOME/.ssh/tracelens-lightsail}
HOST=ubuntu@$IP
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 "$HOST")
cd "$(dirname "$0")/../.."
command -v docker >/dev/null || export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"

IMAGE_INPUTS=(Dockerfile .dockerignore package.json package-lock.json index.html vite.config.ts tsconfig.json server.ts src data evaluation)
[ -z "$(git status --porcelain -- "${IMAGE_INPUTS[@]}")" ] || { echo "Uncommitted image inputs; commit and verify again." >&2; exit 1; }
REL=outputs/release
TAG=${RELEASE:-$(ls -t "$REL"/careeros-*-careeros.json 2>/dev/null | head -1 | sed -E 's#.*/careeros-([0-9a-f]{12}-careeros)\.json#\1#')}
[ -n "$TAG" ] && [ -f "$REL/careeros-$TAG.tar.gz" ] || { echo "No verified /careeros release. Run: BASE_PATH=/careeros bash scripts/verify_docker.sh" >&2; exit 1; }
META="$REL/careeros-$TAG.json"
[ "$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['base_path'])" "$META")" = /careeros ] || { echo "Release $TAG was not built for /careeros" >&2; exit 1; }
BUILT_FROM=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['revision'])" "$META")
git diff --quiet "$BUILT_FROM" HEAD -- "${IMAGE_INPUTS[@]}" || { echo "Image inputs changed since $TAG was verified." >&2; exit 1; }
(cd "$REL" && shasum -a 256 -c "careeros-$TAG.tar.gz.sha256" >/dev/null) || { echo "Local archive checksum mismatch" >&2; exit 1; }
SHA=$(cut -d' ' -f1 "$REL/careeros-$TAG.tar.gz.sha256")
IMAGE_ID=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['image_id'])" "$META")
echo "Release careeros:$TAG  revision $BUILT_FROM  image $IMAGE_ID"

"${SSH[@]}" "docker network inspect tracelens_default >/dev/null" || { echo "tracelens_default network missing: is TraceLens running?" >&2; exit 1; }
[ "$("${SSH[@]}" 'df --output=avail -m / | tail -1' | tr -d ' ')" -gt 3000 ] || { echo "Less than 3 GB free on the instance" >&2; exit 1; }
if ! "${SSH[@]}" "docker image inspect careeros:$TAG --format '{{.Id}}'" 2>/dev/null | grep -qx "$IMAGE_ID"; then
  scp -q -i "$KEY" "$REL/careeros-$TAG.tar.gz" "$HOST:/tmp/careeros-$TAG.tar.gz"
  "${SSH[@]}" "echo '$SHA  /tmp/careeros-$TAG.tar.gz' | sha256sum -c --quiet && gunzip -c /tmp/careeros-$TAG.tar.gz | docker load >/dev/null && rm /tmp/careeros-$TAG.tar.gz"
fi
[ "$("${SSH[@]}" "docker image inspect careeros:$TAG --format '{{.Id}}'")" = "$IMAGE_ID" ] || { echo "Image ID mismatch after load" >&2; exit 1; }
echo "Remote image ID matches the verified image."

"${SSH[@]}" "sudo install -d -o ubuntu -g ubuntu -m 755 /opt/careeros"
scp -q -i "$KEY" deploy/shared-tracelens/compose.yaml deploy/shared-tracelens/env.example deploy/shared-tracelens/app.env.example \
  deploy/shared-tracelens/healthwatch-app.sh deploy/shared-tracelens/rollback-app.sh "$HOST:/opt/careeros/"
"${SSH[@]}" "TAG=$TAG REV=$BUILT_FROM bash -s" <<'REMOTE'
set -euo pipefail
cd /opt/careeros
[ -f .env ] || cp env.example .env
[ -f app.env ] || cp app.env.example app.env
chmod 600 .env app.env; chmod 755 healthwatch-app.sh rollback-app.sh
grep -qE '^GEMINI_API_KEY=.+' app.env || echo "NOTE: GEMINI_API_KEY is empty; AI features will say 'not configured' until set-gemini-key.sh runs." >&2
PREVIOUS=$(grep -E '^CAREEROS_TAG=' .env | cut -d= -f2- || true); [ "$PREVIOUS" = REPLACE_WITH_TAG ] && PREVIOUS=
sed -i "s/^CAREEROS_TAG=.*/CAREEROS_TAG=$TAG/" .env
echo "$(date -u +%FT%TZ) previous=${PREVIOUS:-none} new=$TAG revision=$REV" | tee -a releases.log
docker compose up -d
for i in $(seq 1 30); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q careeros)")" = healthy ] && break
  sleep 2
  if [ $i = 30 ]; then
    echo "careeros:$TAG did not become healthy." >&2
    if [ -n "$PREVIOUS" ]; then sed -i "s/^CAREEROS_TAG=.*/CAREEROS_TAG=$PREVIOUS/" .env; docker compose up -d; echo "Rolled back to $PREVIOUS." >&2
    else docker compose stop careeros; echo "First release: CareerOS stopped; TraceLens untouched." >&2; fi
    exit 1
  fi
done
echo "*/5 * * * * ubuntu /opt/careeros/healthwatch-app.sh" | sudo tee /etc/cron.d/careeros-healthwatch >/dev/null
docker images careeros --format '{{.Tag}}' | grep -vxE "$TAG|${PREVIOUS:-none}" | xargs -r -I{} docker rmi careeros:{} >/dev/null || true
docker compose ps
REMOTE
