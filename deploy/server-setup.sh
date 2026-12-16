#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 Lightsail instance for CareerOS.
# Run on the instance:  sudo bash server-setup.sh <public-ip>
# Re-running is safe. It does not write any secret: create /etc/careeros/careeros.env yourself (see docs/DEPLOYMENT.md).
set -euo pipefail
PUBLIC_IP="${1:?usage: server-setup.sh <public-ip>}"
NODE_VERSION="v24.20.0"
cd "$(dirname "$0")"

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https xz-utils unattended-upgrades

# 1 GB swap so npm ci cannot exhaust the 1 GB instance.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Node.js from nodejs.org, checksum-verified.
if [ "$(/usr/local/bin/node -v 2>/dev/null || true)" != "$NODE_VERSION" ]; then
  tmp=$(mktemp -d)
  curl -fsSLo "$tmp/node.tar.xz" "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-linux-x64.tar.xz"
  curl -fsSLo "$tmp/SHASUMS256.txt" "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt"
  (cd "$tmp" && grep " node-$NODE_VERSION-linux-x64.tar.xz\$" SHASUMS256.txt | sed 's/node-.*/node.tar.xz/' | sha256sum -c -)
  tar -xJf "$tmp/node.tar.xz" -C /usr/local --strip-components=1 --exclude=CHANGELOG.md --exclude=LICENSE --exclude=README.md
  rm -rf "$tmp"
fi

# Caddy from its official apt repository.
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q && apt-get install -y -q caddy
fi

# Service account and directories.
id careeros >/dev/null 2>&1 || useradd --system --home /opt/careeros --shell /usr/sbin/nologin careeros
install -d -o root -g root -m 755 /opt/careeros /opt/careeros/releases
install -d -o root -g root -m 700 /etc/careeros
install -d -o caddy -g caddy -m 750 /var/log/caddy

# Bounded logs: journald capped at 200 MB / 14 days.
install -d /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=200M\nMaxRetentionSec=14day\n' > /etc/systemd/journald.conf.d/careeros.conf
systemctl restart systemd-journald

install -m 644 careeros.service /etc/systemd/system/careeros.service
sed "s/PUBLIC_IP/$PUBLIC_IP/g" Caddyfile > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl daemon-reload
systemctl enable careeros caddy
systemctl reload-or-restart caddy
echo "Setup complete. Next: create /etc/careeros/careeros.env (mode 600), then run deploy/deploy.sh from your machine."
