# Архитектура Deimos

## Компоненты

Всё работает в одном Docker-контейнере (`node:22-bookworm-slim` + `tini`):

- **Deimos Server** (`server/`): Express 5 + TypeScript + SQLite (`better-sqlite3`, режим WAL). Хранит состояние в `/data/deimos.db`, обслуживает REST API, отдаёт собранный SPA-интерфейс (`web/dist`) и управляет дочерними процессами `mita`.
- **Deimos Web** (`web/`): React 19 + Vite + Tailwind CSS + клиентская генерация QR-кодов (`qrcode`).
- **mita** (`/usr/local/bin/mita`): официальный серверный бинарник из релизов `enfein/mieru`, скачиваемый при сборке Docker-образа с проверкой SHA-256.

## Супервизор `mita`

Каждый пресет запускается отдельным процессом:

```text
MITA_CONFIG_JSON_FILE=/data/mita/preset-<id>.json \
MITA_UDS_PATH=/var/run/deimos/mita-<id>.sock \
MITA_INSECURE_UDS=1 \
mita run
```

1. При старте и после любого изменения клиентов или пресетов вызывается `mitaManager.reconcile()`.
2. Если у пресета 0 активных клиентов (все выключены или истёк срок действия) либо пресет отключён — процесс останавливается.
3. Если изменились **только** список пользователей или `loggingLevel` — вызывается `mita reload` через UDS-сокет (текущие соединения не разрываются).
4. Если изменились `portBindings`, `mtu`, `dualStack` или `trafficPattern` — перезапускается только процесс этого пресета (`SIGTERM`, затем через 3 с `SIGKILL`).
5. При неожиданном падении процесс перезапускается автоматически с экспоненциальной задержкой (2–15 с).

## Хранение данных

- `/data/deimos.db` — база SQLite (администратор, сессии, настройки, пресеты, клиенты, токены установки).
- `/data/mita/preset-<id>.json` — сгенерированные конфиги `mita` (права `0600`).
- `/data/tls/{cert,key}.pem` — TLS-сертификаты панели (если включён HTTPS).
- `/var/run/deimos/mita-<id>.sock` — UNIX-сокеты управления (в `tmpfs`).
