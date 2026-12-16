#!/usr/bin/env bash
# Switch the live service back to the previous (or a named) release.
# Usage: deploy/rollback.sh <public-ip> [release-id] [ssh-key]
set -euo pipefail
HOST="${1:?usage: deploy/rollback.sh <public-ip> [release-id] [ssh-key]}"
TARGET="${2:-}"; KEY="${3:-$HOME/.ssh/careeros_lightsail}"
ssh -i "$KEY" "ubuntu@$HOST" sudo bash -s -- "$TARGET" <<'REMOTE'
set -euo pipefail
CUR="$(basename "$(readlink -f /opt/careeros/current)")"
T="${1:-$(ls -1t /opt/careeros/releases | grep -vx "$CUR" | head -1)}"
[ -d "/opt/careeros/releases/$T" ] || { echo "No release $T. Available:"; ls -1t /opt/careeros/releases; exit 1; }
ln -sfn "/opt/careeros/releases/$T" /opt/careeros/current
echo "BUILD_ID=$T" > /etc/careeros/build.env
systemctl restart careeros && sleep 3
curl -fsS http://127.0.0.1:3000/api/ready && echo && echo "Rolled back from $CUR to $T"
REMOTE
