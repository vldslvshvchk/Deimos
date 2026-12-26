#!/usr/bin/env bash
set -euo pipefail

# Deimos — Self-hosted Mieru management panel installer
# One-line install:
#   curl -fsSL https://raw.githubusercontent.com/vldslvshvchk/Deimos/main/deploy.sh | sudo bash
#
# Optional overrides:
#   PORT=8443 DEIMOS_HOST=proxy.example.com curl -fsSL https://raw.githubusercontent.com/vldslvshvchk/Deimos/main/deploy.sh | sudo -E bash

INSTALL_DIR="${DEIMOS_DIR:-/opt/deimos}"
USER_IMAGE="${DEIMOS_IMAGE:-}"
DEIMOS_HOST="${DEIMOS_HOST:-}"
USER_PORT="${PORT:-}"
USER_MIERU_VERSION="${MIERU_VERSION:-}"

if [ "$(id -u)" -ne 0 ]; then
  echo "[Deimos] Please run as root (sudo)." >&2
  exit 1
fi

port_in_use() {
  local p="$1"
  if command -v ss >/dev/null 2>&1; then
    ss -H -ltn "sport = :${p}" 2>/dev/null | grep -q .
    return $?
  fi
  if command -v netstat >/dev/null 2>&1; then
    netstat -ltn 2>/dev/null | awk '{print $4}' | grep -qE ":${p}$"
    return $?
  fi
  return 1
}

pick_random_port() {
  local attempt candidate
  for attempt in $(seq 1 30); do
    candidate="$(shuf -i 20000-60000 -n 1 2>/dev/null || echo $((20000 + RANDOM % 40000)))"
    if ! port_in_use "$candidate"; then
      echo "$candidate"
      return 0
    fi
  done
  echo "9443"
}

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

mkdir -p "$INSTALL_DIR"

# Preserve existing .env values on re-run / upgrade
EXTRA_ENV=""
if [ -f "$INSTALL_DIR/.env" ]; then
  EXISTING_PORT="$(grep -E '^PORT=' "$INSTALL_DIR/.env" | tail -n1 | cut -d= -f2- || true)"
  EXISTING_HOST="$(grep -E '^DEIMOS_HOST=' "$INSTALL_DIR/.env" | tail -n1 | cut -d= -f2- || true)"
  EXISTING_IMAGE="$(grep -E '^DEIMOS_IMAGE=' "$INSTALL_DIR/.env" | tail -n1 | cut -d= -f2- || true)"
  EXISTING_MIERU="$(grep -E '^MIERU_VERSION=' "$INSTALL_DIR/.env" | tail -n1 | cut -d= -f2- || true)"
  EXTRA_ENV="$(grep -Ev '^(HOST|PORT|DEIMOS_HOST|DEIMOS_IMAGE|MIERU_VERSION|TRUST_PROXY)=' "$INSTALL_DIR/.env" || true)"
else
  EXISTING_PORT=""
  EXISTING_HOST=""
  EXISTING_IMAGE=""
  EXISTING_MIERU=""
fi

if [ -n "$USER_IMAGE" ]; then
  IMAGE="$USER_IMAGE"
elif [ -n "$EXISTING_IMAGE" ]; then
  IMAGE="$EXISTING_IMAGE"
else
  IMAGE="ghcr.io/vldslvshvchk/deimos:latest"
fi

if [ -n "$USER_MIERU_VERSION" ]; then
  MIERU_VERSION="$USER_MIERU_VERSION"
elif [ -n "$EXISTING_MIERU" ]; then
  MIERU_VERSION="$EXISTING_MIERU"
else
  MIERU_VERSION="3.41.0"
fi

if [ -n "$USER_PORT" ]; then
  PORT="$USER_PORT"
elif [ -n "$EXISTING_PORT" ]; then
  PORT="$EXISTING_PORT"
else
  PORT="$(pick_random_port)"
fi

if [ -z "$DEIMOS_HOST" ]; then
  if [ -n "$EXISTING_HOST" ]; then
    DEIMOS_HOST="$EXISTING_HOST"
  else
    DEIMOS_HOST="$(curl -fsS --max-time 4 https://api.ipify.org || curl -fsS --max-time 4 https://ifconfig.me/ip || true)"
  fi
fi

cat > "$INSTALL_DIR/.env" <<EOF
HOST=0.0.0.0
PORT=${PORT}
DEIMOS_HOST=${DEIMOS_HOST}
DEIMOS_IMAGE=${IMAGE}
MIERU_VERSION=${MIERU_VERSION}
TRUST_PROXY=true
EOF
if [ -n "$EXTRA_ENV" ]; then
  printf '%s\n' "$EXTRA_ENV" >> "$INSTALL_DIR/.env"
fi

cat > "$INSTALL_DIR/docker-compose.yml" <<'EOF'
services:
  deimos:
    image: ${DEIMOS_IMAGE:-ghcr.io/vldslvshvchk/deimos:latest}
    container_name: deimos
    restart: unless-stopped
    network_mode: host
    env_file:
      - path: .env
        required: false
    environment:
      HOST: ${HOST:-0.0.0.0}
      PORT: ${PORT:-9443}
      DEIMOS_HOST: ${DEIMOS_HOST:-}
      DATA_DIR: /data
      RUN_DIR: /var/run/deimos
      MITA_BIN: /usr/local/bin/mita
      MIERU_VERSION: ${MIERU_VERSION:-3.41.0}
    volumes:
      - deimos_data:/data
      - type: bind
        source: /etc/letsencrypt
        target: /etc/letsencrypt
        read_only: true
        bind:
          create_host_path: true
      - type: bind
        source: /root/cert
        target: /root/cert
        read_only: true
        bind:
          create_host_path: true
      - type: bind
        source: /root/.acme.sh
        target: /root/.acme.sh
        read_only: true
        bind:
          create_host_path: true
    tmpfs:
      - /var/run/deimos

volumes:
  deimos_data:
    name: deimos_data
EOF

cd "$INSTALL_DIR"

echo "[Deimos] Pulling ${IMAGE}..."
docker compose pull

echo "[Deimos] Starting Deimos container..."
docker compose up -d --remove-orphans

echo "[Deimos] Waiting for healthcheck..."
READY=0
for _ in $(seq 1 20); do
  if curl -fsSk --max-time 2 "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1 || \
     curl -fsSk --max-time 2 "https://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done

echo ""
echo "=========================================================="
if [ "$READY" -eq 1 ]; then
  echo "  Deimos is up and running!"
else
  echo "  Deimos container started (still initializing)."
  echo "  Check logs: docker logs -f deimos"
fi
echo "  Panel URL:    http://${DEIMOS_HOST:-<SERVER_IP>}:${PORT}"
echo "  Install dir:  ${INSTALL_DIR}"
echo "  Image:        ${IMAGE}"
echo ""
echo "  Remember to allow in your firewall (ufw/nftables/panel):"
echo "    - TCP ${PORT}           (Web panel)"
echo "    - TCP/UDP 2012-2022     (Default Mieru preset; adjust per preset)"
echo ""
echo "  Tip: for production HTTPS, put Caddy/Nginx in front of"
echo "       127.0.0.1:${PORT} and close TCP ${PORT} externally."
echo "=========================================================="
