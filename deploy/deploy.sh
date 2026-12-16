#!/usr/bin/env bash
# Build the committed HEAD locally and deploy it as a new release; rolls back automatically if it fails its readiness check.
# Usage (from the repository root):  deploy/deploy.sh <public-ip> [ssh-key]
set -euo pipefail
HOST="${1:?usage: deploy/deploy.sh <public-ip> [ssh-key]}"
KEY="${2:-$HOME/.ssh/careeros_lightsail}"
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "ubuntu@$HOST")

[ -z "$(git status --porcelain)" ] || { echo "Commit your changes first: only committed code is deployed." >&2; exit 1; }
BUILD_ID="$(git rev-parse --short=12 HEAD)-$(date -u +%Y%m%dT%H%M%SZ)"
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
git archive HEAD | tar -x -C "$work"
(cd "$work" && npm ci --no-audit --no-fund >/dev/null && npm run build >/dev/null)
tar -C "$work" -czf "$work/release.tgz" dist data evaluation package.json package-lock.json
scp -i "$KEY" -q "$work/release.tgz" "ubuntu@$HOST:/tmp/careeros-release.tgz"

"${SSH[@]}" sudo bash -s -- "$BUILD_ID" <<'REMOTE'
set -euo pipefail
BUILD_ID="$1"; R=/opt/careeros/releases/$BUILD_ID
PREV="$(readlink -f /opt/careeros/current 2>/dev/null || true)"
mkdir -p "$R" && tar -xzf /tmp/careeros-release.tgz -C "$R" && rm /tmp/careeros-release.tgz
(cd "$R" && npm ci --omit=dev --no-audit --no-fund >/dev/null)
chown -R root:root "$R" && chmod -R go-w "$R"
ln -sfn "$R" /opt/careeros/current.new && mv -T /opt/careeros/current.new /opt/careeros/current
echo "BUILD_ID=$BUILD_ID" > /etc/careeros/build.env
systemctl restart careeros
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:3000/api/ready | grep -q '"ready":true'; then echo "Deployed $BUILD_ID"; break; fi
  sleep 1
  if [ "$i" = 30 ]; then
    echo "Release $BUILD_ID failed its readiness check." >&2
    if [ -n "$PREV" ]; then
      ln -sfn "$PREV" /opt/careeros/current; echo "BUILD_ID=$(basename "$PREV")" > /etc/careeros/build.env
      systemctl restart careeros; echo "Rolled back to $(basename "$PREV")." >&2
    fi
    exit 1
  fi
done
# Keep the newest 3 releases for rollback.
ls -1dt /opt/careeros/releases/* | tail -n +4 | xargs -r rm -rf
REMOTE
echo "Deployed commit $(git rev-parse HEAD) as $BUILD_ID"
