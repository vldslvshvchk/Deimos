import type { ClientRecord, PresetRecord } from '../db/types.js';
import { env } from '../env.js';
import { buildClientJsonConfig, buildMierusLink } from '../mita/config.js';

export function buildInstallScript(
  preset: PresetRecord,
  client: ClientRecord,
  publicHost: string,
): string {
  const clientJson = JSON.stringify(buildClientJsonConfig(preset, client, publicHost), null, 2);
  const shareLink = buildMierusLink(preset, client, publicHost);
  const version = env.mieruVersion;
  const safeName = `${preset.name}-${client.name}`.replace(/[^a-zA-Z0-9._-]/g, '_');

  return `#!/bin/sh
# Deimos Mieru client installer — client: ${safeName}
# Share link: ${shareLink}
set -eu

MIERU_VERSION="${version}"
INSTALL_DIR="/opt/deimos-client"
CONFIG_FILE="$INSTALL_DIR/client.json"
BIN_PATH="$INSTALL_DIR/mieru"
SOCKS_PORT="${preset.clientSocks5Port}"
HTTP_PORT="${preset.clientHttpProxyPort}"

if [ "$(id -u)" -ne 0 ]; then
  echo "[Deimos] Please run as root." >&2
  exit 1
fi

ARCH_RAW="$(uname -m)"
case "$ARCH_RAW" in
  x86_64|amd64) MIERU_ARCH="amd64" ;;
  aarch64|arm64) MIERU_ARCH="arm64" ;;
  *)
    echo "[Deimos] Prebuilt official mieru release not available for arch: $ARCH_RAW" >&2
    echo "[Deimos] Supported prebuilt architectures: amd64 (x86_64), arm64 (aarch64)." >&2
    echo "[Deimos] For routers (mips/mipsel/armv7), cross-compile mieru with Go or import the link into Mihomo/OpenClash/PassWall." >&2
    echo "[Deimos] Share link: ${shareLink}" >&2
    exit 1
    ;;
esac

DOWNLOAD_URL="https://github.com/enfein/mieru/releases/download/v\${MIERU_VERSION}/mieru_\${MIERU_VERSION}_linux_\${MIERU_ARCH}.tar.gz"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "[Deimos] Downloading mieru v\${MIERU_VERSION} (\${MIERU_ARCH})..."
if command -v curl >/dev/null 2>&1; then
  curl -fsSL "$DOWNLOAD_URL" -o "$TMP_DIR/mieru.tar.gz"
elif command -v wget >/dev/null 2>&1; then
  wget -qO "$TMP_DIR/mieru.tar.gz" "$DOWNLOAD_URL"
else
  echo "[Deimos] curl or wget is required." >&2
  exit 1
fi

echo "[Deimos] Extracting binary..."
tar -xzf "$TMP_DIR/mieru.tar.gz" -C "$TMP_DIR"
MIERU_FOUND="$(find "$TMP_DIR" -type f -name mieru | head -n 1)"
if [ -z "$MIERU_FOUND" ]; then
  echo "[Deimos] mieru binary not found in archive." >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR"
cp "$MIERU_FOUND" "$BIN_PATH"
chmod 755 "$BIN_PATH"

if [ -d /opt/bin ]; then
  ln -sf "$BIN_PATH" /opt/bin/mieru
elif [ -d /usr/local/bin ]; then
  ln -sf "$BIN_PATH" /usr/local/bin/mieru
fi

cat > "$CONFIG_FILE" << 'DEIMOS_EOF'
${clientJson}
DEIMOS_EOF
chmod 600 "$CONFIG_FILE"

cat > "$INSTALL_DIR/uninstall.sh" << 'UNINSTALL_EOF'
${buildUninstallScript().trimEnd()}
UNINSTALL_EOF
chmod 755 "$INSTALL_DIR/uninstall.sh"

SERVICE_HINT=""
if [ -f /etc/openwrt_release ] && command -v uci >/dev/null 2>&1; then
  echo "[Deimos] Detected OpenWrt/ImmortalWrt — configuring procd service..."
  cat > /etc/init.d/deimos-mieru << 'OPENWRT_EOF'
#!/bin/sh /etc/rc.common
START=99
STOP=10
USE_PROCD=1

start_service() {
  procd_open_instance
  procd_set_param command /opt/deimos-client/mieru run
  procd_set_param env MIERU_CONFIG_JSON_FILE=/opt/deimos-client/client.json
  procd_set_param respawn
  procd_set_param stdout 1
  procd_set_param stderr 1
  procd_close_instance
}
OPENWRT_EOF
  chmod +x /etc/init.d/deimos-mieru
  /etc/init.d/deimos-mieru enable
  /etc/init.d/deimos-mieru restart
  SERVICE_HINT="/etc/init.d/deimos-mieru {start|stop|restart|status}"
elif command -v ndmc >/dev/null 2>&1 && [ -d /opt/etc/init.d ]; then
  echo "[Deimos] Detected Keenetic/Entware — configuring init script..."
  cat > /opt/etc/init.d/S99deimos-mieru << 'ENTWARE_EOF'
#!/bin/sh
PIDFILE=/opt/var/run/deimos-mieru.pid
LOGFILE=/opt/var/log/deimos-mieru.log
BIN=/opt/deimos-client/mieru
CONF=/opt/deimos-client/client.json
export MIERU_CONFIG_JSON_FILE="$CONF"

is_running() {
  [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null
}

case "$1" in
  start)
    if is_running; then
      echo "deimos-mieru is already running (PID $(cat "$PIDFILE"))"
      exit 0
    fi
    mkdir -p /opt/var/run /opt/var/log
    "$BIN" run >> "$LOGFILE" 2>&1 &
    echo $! > "$PIDFILE"
    echo "deimos-mieru started (PID $!)"
    ;;
  stop)
    if is_running; then
      kill "$(cat "$PIDFILE")" 2>/dev/null || true
      sleep 1
      kill -9 "$(cat "$PIDFILE")" 2>/dev/null || true
      rm -f "$PIDFILE"
      echo "deimos-mieru stopped"
    else
      rm -f "$PIDFILE"
      echo "deimos-mieru is not running"
    fi
    ;;
  restart)
    "$0" stop
    "$0" start
    ;;
  status)
    if is_running; then
      echo "deimos-mieru is running (PID $(cat "$PIDFILE"))"
      exit 0
    fi
    echo "deimos-mieru is stopped"
    exit 1
    ;;
  *)
    echo "Usage: $0 {start|stop|restart|status}"
    exit 1
    ;;
esac
ENTWARE_EOF
  chmod +x /opt/etc/init.d/S99deimos-mieru
  /opt/etc/init.d/S99deimos-mieru restart
  SERVICE_HINT="/opt/etc/init.d/S99deimos-mieru {start|stop|restart|status}"
elif command -v systemctl >/dev/null 2>&1; then
  echo "[Deimos] Detected systemd — configuring deimos-mieru.service..."
  cat > /etc/systemd/system/deimos-mieru.service << 'SYSTEMD_EOF'
[Unit]
Description=Deimos Mieru Client
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
Environment="MIERU_CONFIG_JSON_FILE=/opt/deimos-client/client.json"
ExecStart=/opt/deimos-client/mieru run
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
SYSTEMD_EOF
  systemctl daemon-reload
  systemctl enable --now deimos-mieru.service
  SERVICE_HINT="systemctl {status|restart|stop} deimos-mieru"
else
  echo "[Deimos] No supported init system detected. Start manually with:"
  echo "  MIERU_CONFIG_JSON_FILE=$CONFIG_FILE $BIN_PATH run"
fi

echo ""
echo "[Deimos] Installed successfully!"
echo "  SOCKS5 proxy: 127.0.0.1:\${SOCKS_PORT}"
echo "  HTTP proxy:   127.0.0.1:\${HTTP_PORT}"
echo "  Binary:       \${BIN_PATH}"
echo "  Config file:  \${CONFIG_FILE}"
if [ -n "$SERVICE_HINT" ]; then
  echo "  Service:      \${SERVICE_HINT}"
fi
echo "  Uninstall:    \${INSTALL_DIR}/uninstall.sh"
echo "  Share link:   ${shareLink}"
`;
}

export function buildUninstallScript(): string {
  return `#!/bin/sh
set -eu
if [ "$(id -u)" -ne 0 ]; then
  echo "[Deimos] Please run as root." >&2
  exit 1
fi

if command -v systemctl >/dev/null 2>&1 && [ -f /etc/systemd/system/deimos-mieru.service ]; then
  systemctl disable --now deimos-mieru.service || true
  rm -f /etc/systemd/system/deimos-mieru.service
  systemctl daemon-reload || true
fi

if [ -f /etc/init.d/deimos-mieru ]; then
  /etc/init.d/deimos-mieru stop || true
  /etc/init.d/deimos-mieru disable || true
  rm -f /etc/init.d/deimos-mieru
fi

if [ -f /opt/etc/init.d/S99deimos-mieru ]; then
  /opt/etc/init.d/S99deimos-mieru stop || true
  rm -f /opt/etc/init.d/S99deimos-mieru
fi

rm -f /opt/var/run/deimos-mieru.pid /opt/bin/mieru /usr/local/bin/mieru
rm -rf /opt/deimos-client
echo "[Deimos] Client uninstalled."
`;
}
