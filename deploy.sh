#!/usr/bin/env bash
set -euo pipefail

# Deimos — Self-hosted Mieru management panel installer
# Usage: sudo bash deploy.sh

INSTALL_DIR="${DEIMOS_DIR:-/opt/deimos}"
PORT="${PORT:-51832}"
DEIMOS_HOST="${DEIMOS_HOST:-}"
MIERU_VERSION="${MIERU_VERSION:-3.41.0}"

if [ "$(id -u)" -ne 0 ]; then
  echo "[Deimos] Please run as root (sudo)." >&2
  exit 1
fi

echo "[Deimos] Checking Docker..."
if ! command -v docker >/dev/null 2>&1; then
  echo "[Deimos] Installing Docker..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker || true
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "[Deimos] docker compose plugin is required." >&2
  exit 1
fi

if [ -z "$DEIMOS_HOST" ]; then
  DEIMOS_HOST="$(curl -fsS --max-time 4 https://api.ipify.org || true)"
fi

mkdir -p "$INSTALL_DIR"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ "$SCRIPT_DIR" != "$INSTALL_DIR" ] && [ -f "$SCRIPT_DIR/Dockerfile" ]; then
  echo "[Deimos] Syncing project files to $INSTALL_DIR..."
  cp -a "$SCRIPT_DIR"/. "$INSTALL_DIR"/
fi

cd "$INSTALL_DIR"

if [ ! -f .env ]; then
  cat > .env <<EOF
HOST=0.0.0.0
PORT=${PORT}
DEIMOS_HOST=${DEIMOS_HOST}
MIERU_VERSION=${MIERU_VERSION}
TRUST_PROXY=true
EOF
  echo "[Deimos] Created $INSTALL_DIR/.env"
fi

echo "[Deimos] Building and starting container..."
docker compose up -d --build

# Open firewall hint
echo ""
echo "=========================================================="
echo "  Deimos is up and running!"
echo "  Panel URL:    http://${DEIMOS_HOST:-<SERVER_IP>}:${PORT}"
echo "  Install dir:  ${INSTALL_DIR}"
echo ""
echo "  Remember to allow in your firewall (ufw/nftables/panel):"
echo "    - TCP ${PORT}       (Web panel)"
echo "    - TCP 2012-2022     (Default Mieru preset; adjust per preset)"
echo "=========================================================="
