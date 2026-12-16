#!/usr/bin/env bash
# One-time setup of a fresh Lightsail Ubuntu 24.04 LTS instance for CareerOS.
# Use as the Lightsail "launch script", or run once over SSH:  sudo bash setup-instance.sh
# Installs Docker Engine + Compose plugin from Docker's official apt repository,
# adds a 2 GiB swap file as an OOM safety net, and creates /opt/careeros.
# Lightsail prepends its own /bin/sh script to the launch script, so this file can be run by
# dash: re-execute under bash before using bash-only options (found on the first launch).
if [ -z "${BASH_VERSION:-}" ]; then
  exec /bin/bash -c "$(sed -n '/^# ---- bash from here ----$/,$p' "$0")"
fi
# ---- bash from here ----
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl

# Docker's official repository (https://docs.docker.com/engine/install/ubuntu/)
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
usermod -aG docker ubuntu   # default Lightsail Ubuntu user; re-login for it to apply

# Swap: the 1 GB plan has ~0.6 GB free after OS + Docker; swap absorbs rare spikes instead of OOM kills.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-careeros.conf
fi

install -d -o ubuntu -g ubuntu /opt/careeros
docker version
docker compose version
echo "Instance ready. Next: run deploy/lightsail/ship-image.sh from your Mac."
