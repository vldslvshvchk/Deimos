# Deimos

[![Release](https://img.shields.io/github/v/release/vldslvshvchk/Deimos)](https://github.com/vldslvshvchk/Deimos/releases)
[![CI](https://github.com/vldslvshvchk/Deimos/actions/workflows/ci.yml/badge.svg)](https://github.com/vldslvshvchk/Deimos/actions/workflows/ci.yml)
[![Publish Docker Image](https://github.com/vldslvshvchk/Deimos/actions/workflows/publish-image.yml/badge.svg)](https://github.com/vldslvshvchk/Deimos/actions/workflows/publish-image.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Русский** | [English](#english)

Deimos — self-hosted веб-панель управления прокси-сервером **Mieru** (`enfein/mieru` / `mita`) в одном Docker-контейнере (`amd64` и `arm64`). Проект написан с нуля как лёгкий аналог PhobosWG для чистого протокола Mieru (без WireGuard и WARP).

## Возможности

- **Мульти-пресетная архитектура:** несколько независимых процессов `mita`, у каждого свои диапазоны портов (`TCP`/`UDP`), `MTU`, `multiplexing`, `handshakeMode`, `dualStack`, `loggingLevel` и `trafficPattern`.
- **Умная синхронизация:** при изменении пользователей или уровня логов применяется горячая перезагрузка (`mita reload`) без обрыва текущих соединений; при изменении портов или `trafficPattern` перезапускается только затронутый пресет.
- **Управление клиентами:** автогенерация логина и пароля, назначение пресета, срок действия (с автоматическим отключением), квоты трафика (`quotas`), заметки и мгновенная смена пароля.
- **Экспорт подключений:**
  - ссылки **`mierus://`** и полные **`mieru://`** (base64 protobuf через официальный бинарник `mieru`) + QR-код (для awg-manager, Karing, Exclave, husi + mieru plugin);
  - **постоянная ссылка подписки** (`/api/sub/<token>?format=mierus|mieru|singbox|mihomo|json`);
  - готовый **`sing-box` outbound JSON** (прямой импорт в [hoaxisr/awg-manager](https://github.com/hoaxisr/awg-manager) и sing-box, включая `mips`/`mipsel` роутеры);
  - готовый **YAML-фрагмент для Mihomo / Clash Meta** (`udp: true` и `traffic-pattern`);
  - официальный **JSON-профиль** для `mieru` CLI;
  - однострочная команда установки (`/api/install/<token>`) для Linux (systemd), OpenWrt/ImmortalWrt (`procd`) и Keenetic/Netcraze (Entware, с автосозданием `ProxyN` и локальным `/opt/deimos-client/uninstall.sh`).
- **Безопасность и мониторинг:** двухшаговый мастер первичной настройки (включая выбор TLS), сессии в SQLite, rate-limit входа, двухфакторная аутентификация **TOTP (2FA)**, **TLS с горячим переключением без рестарта** (`self-signed` с автопродлением, вставка PEM, пути к файлам `fullchain`/`privkey` с автообновлением, 308 HTTP→HTTPS редирект и проверка пары cert↔key), глобальные значения по умолчанию для новых клиентов (`userconfig`), метрики **Prometheus** (`/metrics`), просмотр логов панели и каждого процесса `mita`, резервное копирование/восстановление JSON.
- **Интерфейс:** русский (по умолчанию) и английский языки, тёмная тема.

## Быстрая установка

Нужен Linux-сервер с публичным IPv4 и правами `root`. Выполните:

```shell
curl -fsSL https://raw.githubusercontent.com/vldslvshvchk/Deimos/main/deploy.sh | sudo bash
```

Скрипт при необходимости установит Docker, подберёт случайный свободный порт панели (`20000–60000`, чтобы снизить шум от сканеров), скачает готовый образ `ghcr.io/vldslvshvchk/deimos:latest`, запустит контейнер и выведет готовый URL панели.

Чтобы задать свой порт или домен:

```shell
PORT=9443 DEIMOS_HOST=proxy.example.com curl -fsSL https://raw.githubusercontent.com/vldslvshvchk/Deimos/main/deploy.sh | sudo -E bash
```

Затем откройте выведенный URL и пройдите мастер первоначальной настройки: создайте учётную запись администратора, проверьте публичный IP/домен и порты пресета по умолчанию (`TCP 2012-2022`).

### Порты файрвола

| Порт | Назначение |
| --- | --- |
| `TCP <PORT>` | Веб-панель Deimos (случайный `20000–60000` при установке; `9443` по умолчанию при ручном запуске) |
| `TCP 2012–2022` | Пресет Mieru по умолчанию, если выбран `TCP` или `TCP + UDP` |
| `UDP 2012–2022` | Пресет Mieru по умолчанию, если выбран `UDP` или `TCP + UDP` |

По умолчанию используется `network_mode: host`, чтобы произвольные диапазоны портов из панели работали без перезапуска Docker Compose и без десятков процессов `docker-proxy`. Для продакшена рекомендуется поставить Caddy/Nginx с HTTPS перед `127.0.0.1:<PORT>` и закрыть прямой доступ к порту панели.

### Обновление и удаление

```shell
# Обновление (с сохранением всех клиентов и настроек в томе deimos_data)
cd /opt/deimos && sudo docker compose pull && sudo docker compose up -d

# Полное удаление (с подтверждением YES)
curl -fsSL https://raw.githubusercontent.com/vldslvshvchk/Deimos/main/destroy.sh | sudo bash
```

## Документация

- [Архитектура Deimos](docs/ARCHITECTURE.md)
- [Подключение клиентов](docs/CLIENTS.md)
- [История изменений](CHANGELOG.md)

## Локальная разработка

Требуется Node.js 22+ и локально установленный бинарник `mita` (опционально — без него панель запускается, но процессы `mita` не стартуют):

```bash
npm --prefix server install
npm --prefix web install
npm run typecheck
npm run build
```

## Благодарности

Deimos написан с нуля и не связан официально с указанными ниже проектами, но во многом опирается на их работу и идеи:

- **[enfein/mieru](https://github.com/enfein/mieru)** — за протокол Mieru, клиент `mieru` и серверный демон `mita` (GPL-3.0). В контейнере `mita` запускается как отдельный процесс и не линкуется с кодом панели.
- **[Ground-Zerro/Phobos](https://github.com/Ground-Zerro/Phobos)** (PhobosWG) — за вдохновение архитектурой единого Docker-контейнера, пресетами, подходом к горячему переключению HTTP/HTTPS (`panelServer`), монтированию TLS-каталогов и удобными скриптами `deploy.sh` / `destroy.sh`.
- **[wg-easy/wg-easy](https://github.com/wg-easy/wg-easy)** © Emile Nijssen — за проект, от которого берёт начало PhobosWG.
- **[MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo)**, **[hoaxisr/awg-manager](https://github.com/hoaxisr/awg-manager)**, **[KaringX/karing](https://github.com/KaringX/karing)**, **[dyhkwong/Exclave](https://github.com/dyhkwong/Exclave)** и **[xchacha20-poly1305/husi](https://github.com/xchacha20-poly1305/husi)** — за поддержку протокола Mieru в клиентских приложениях (и совместимость форматов `mieru://`, `mierus://`, `sing-box` и `traffic-pattern`).

## Лицензия

MIT, см. [LICENSE](LICENSE). Бинарник `mita` распространяется отдельно под лицензией GPL-3.0.

---

# English

Deimos is a self-hosted **Mieru** (`enfein/mieru` / `mita`) proxy management panel running in a single Docker container (`amd64` & `arm64`), written from scratch with a clean TypeScript backend (Express + SQLite) and React + Tailwind UI.

## Features

- Multiple isolated `mita` presets (TCP/UDP port ranges, MTU, multiplexing, 0-RTT handshake, DNS dual-stack, optional `trafficPattern`).
- Smart reconciliation with hot `mita reload` for user/log-level updates and automatic crash restarts.
- Client CRUD with expiration dates, native `mita` traffic quotas, and password rotation.
- Exports: `mierus://` share link + QR code, official `mieru` client JSON, Mihomo/Clash Meta YAML, and short-lived one-line installer (`/api/install/<token>`) for Linux (systemd), OpenWrt (`procd`), and Keenetic (Entware).
- Admin security & ops: setup wizard, TOTP 2FA, TLS (self-signed/custom PEM), Prometheus `/metrics`, live logs viewer, and JSON backup/restore.

## Quick install

```shell
curl -fsSL https://raw.githubusercontent.com/vldslvshvchk/Deimos/main/deploy.sh | sudo bash
```

The installer installs Docker if missing, picks a random free panel port (`20000–60000`, override with `PORT=9443`), pulls `ghcr.io/vldslvshvchk/deimos:latest`, starts the container, and prints the panel URL.

## Uninstall

```shell
curl -fsSL https://raw.githubusercontent.com/vldslvshvchk/Deimos/main/destroy.sh | sudo bash
```

## Acknowledgments

Deimos is written from scratch and is not officially affiliated with the projects below, but gratefully builds upon their work and ideas:

- **[enfein/mieru](https://github.com/enfein/mieru)** — for the Mieru protocol, `mieru` client, and `mita` server daemon (GPL-3.0). `mita` runs as a separate process inside the container and is not linked into the panel.
- **[Ground-Zerro/Phobos](https://github.com/Ground-Zerro/Phobos)** (PhobosWG) — for inspiring the single-container panel layout, presets, first-byte HTTP/HTTPS switcher (`panelServer`), host TLS bind-mounts, and `deploy.sh` / `destroy.sh` UX.
- **[wg-easy/wg-easy](https://github.com/wg-easy/wg-easy)** © Emile Nijssen — the upstream project PhobosWG evolved from.
- **[MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo)**, **[KaringX/karing](https://github.com/KaringX/karing)**, **[dyhkwong/Exclave](https://github.com/dyhkwong/Exclave)**, and **[xchacha20-poly1305/husi](https://github.com/xchacha20-poly1305/husi)** — for Mieru protocol support in client apps.

## License

MIT — see [LICENSE](LICENSE). The `mita` binary is distributed separately under GPL-3.0.
