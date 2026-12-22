#!/usr/bin/env bash
set -euo pipefail

# Deimos uninstaller
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/vldslvshvchk/Deimos/main/destroy.sh | sudo bash

INSTALL_DIR="${DEIMOS_DIR:-/opt/deimos}"
IMAGE="${DEIMOS_IMAGE:-ghcr.io/vldslvshvchk/deimos:latest}"

if [ "$(id -u)" -ne 0 ]; then
  echo "[Deimos] Please run as root (sudo)." >&2
  exit 1
fi

echo "WARNING: This will permanently remove Deimos container, image, data volume (deimos_data), and ${INSTALL_DIR}."

if [ -t 0 ]; then
  read -r -p "Type YES to confirm: " CONFIRM
elif [ -r /dev/tty ]; then
  read -r -p "Type YES to confirm: " CONFIRM < /dev/tty
else
  echo "[Deimos] Cannot read confirmation from non-interactive shell." >&2
  exit 1
fi

if [ "$CONFIRM" != "YES" ]; then
  echo "[Deimos] Aborted."
  exit 0
fi

if [ -d "$INSTALL_DIR" ] && [ -f "$INSTALL_DIR/docker-compose.yml" ]; then
  (cd "$INSTALL_DIR" && docker compose down -v || true)
else
  docker rm -f deimos 2>/dev/null || true
  docker volume rm deimos_data 2>/dev/null || true
fi

docker rmi "$IMAGE" 2>/dev/null || true
docker rmi deimos:latest 2>/dev/null || true

if [ -d "$INSTALL_DIR" ]; then
  rm -rf "$INSTALL_DIR"
fi

echo "[Deimos] Removed completely."
