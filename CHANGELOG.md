# Changelog

Все заметные изменения в **Deimos** фиксируются в этом файле.
Проект придерживается [Semantic Versioning](https://semver.org/lang/ru/).

## [1.10.0] - 2026-12-26

### Added
- **Безопасная проверка обновлений внутри панели:**
  - Новый эндпоинт `GET /api/settings/check-update` (кэш 1 час, ручная проверка через `?force=1`) сверяет текущую версию с последним релизом GitHub (`vldslvshvchk/Deimos/releases/latest`).
  - После авторизации при наличии новой версии появляется аккуратный баннер `UpdateBanner` (можно скрыть для конкретной версии) с переходом на Release Notes и кнопкой копирования команды обновления через `deploy.sh` — без проброса `docker.sock` и лишних прав контейнера.
  - В разделе **Настройки → Основные настройки** добавлена кнопка **«Проверить обновления»**.

### Changed
- **`deploy.sh`:** при повторном запуске (обновлении) теперь сохраняются не только `PORT` и `DEIMOS_HOST`, но и `DEIMOS_IMAGE`, `MIERU_VERSION` и любые пользовательские переменные в `/opt/deimos/.env`.

## [1.9.0] - 2026-12-26

### Added
- **Светлая тема и переключатель тем (`Светлая / Авто / Тёмная`):**
  - Цветовая система переведена на CSS-переменные (`tailwind.config.ts` с `darkMode: 'class'`, `web/src/index.css`) с полной поддержкой всех экранов, таблиц, модальных окон, логов и графиков в обеих темах.
  - По умолчанию включён режим **«Авто»**, определяющий тему устройства через `prefers-color-scheme` и реагирующий на её смену без перезагрузки страницы.
  - Добавлен inline-скрипт в `index.html` для предотвращения мигания неправильной темы при загрузке страницы.
  - Переключатель `ThemeToggle` добавлен на экран входа, в мастер настройки, в боковое меню (на десктопе и мобильных) и в **Настройки**.

## [1.8.2] - 2026-12-26

### Changed
- **Заголовок сайта и брендинг:** `<title>` упрощён до `Deimos`, убраны подписи `Панель управления Mieru` / `Mieru Panel` на странице входа, мастере настройки и в боковой панели.
- **Новая SVG-иконка (favicon + логотип):** стилизованный спутник Марса Деймос в затмении (отсылка к Phobos и «невидимому» Mieru) с орбитальным кольцом (`web/public/favicon.svg`, `DeimosLogo.tsx`).
- **Вкладка «Установка»:** убрана лишняя генерация команды удаления — оставлена только команда установки и подсказка о локальном `/opt/deimos-client/uninstall.sh`.

## [1.8.1] - 2026-12-25

### Changed
- **Явный переключатель Вкл/Выкл (toggle switch)** рядом со статусом каждого клиента в таблице **Клиенты** (выключенные строки также слегка приглушаются), вместо неочевидной кликабельной метки статуса.

## [1.8.0] - 2026-12-25

### Added
- **Телеметрия клиентов в реальном времени (как в PhobosWG):**
  - Встроенный zero-dependency gRPC/protobuf клиент (`server/src/mita/grpcMetrics.ts`) опрашивает `ServerManagementService/GetUsers` по UDS-сокету `mita` каждые 3 секунды с точностью до 1 байта.
  - В строке каждого клиента отображаются: индикатор **Онлайн / Офлайн** (и время последней активности), **скорость загрузки/отдачи (`↓ / ↑`)**, накопленный трафик и **живой SVG-график** скорости (`TrafficSparkline.tsx`, последние ~90 с).
  - Добавлен эндпоинт `GET /api/clients/stats`.
  - В Prometheus `/metrics` добавлены метрики `deimos_client_online`, `deimos_client_download_bytes`, `deimos_client_upload_bytes`.

## [1.7.1] - 2026-12-25

### Fixed
- `uninstall.sh` теперь также удаляет лог-файл `/opt/var/log/deimos-mieru.log`, не оставляя на роутере никаких файлов Deimos.

## [1.7.0] - 2026-12-24

### Added
- **Обязательный повторный вход после обновления панели:** при старте сравнивается `lastAppVersion` в SQLite с текущей версией `package.json`; при изменении версии все активные сессии автоматически аннулируются (`DELETE FROM sessions`).
- **Настраиваемый таймаут сессии администратора** (`sessionTimeoutMinutes`, от 5 до 43 200 минут / 30 дней, по умолчанию 7 дней) в разделе **Настройки → Безопасность** с быстрыми пресетами (`15m`, `1h`, `6h`, `24h`, `7d`, `30d`). При уменьшении таймаута срок уже открытых сессий сразу ограничивается новым значением.

## [1.6.0] - 2026-12-24

### Added
- **Официальный бинарник `mieru` внутри Docker-образа** (скачивается с проверкой SHA-256 рядом с `mita`):
  - **полная ссылка `mieru://`** (base64 protobuf через `mieru export config`) во вкладке *Ссылки mieru(s)://*;
  - **точное кодирование `traffic-pattern`** (base64 protobuf через `mieru export traffic-pattern`) теперь автоматически включается в **`mierus://`**, **Mihomo YAML** и **sing-box JSON**.
- **Экспорт `sing-box / AWG Manager`:** новая вкладка с готовым JSON `{ "outbounds": [...] }` (группировка по `TCP`/`UDP`, `server_port`/`server_ports`, `multiplexing`, `traffic_pattern`), полностью совместимая с [hoaxisr/awg-manager](https://github.com/hoaxisr/awg-manager).
- **Постоянные ссылки подписки `/api/sub/:token`:**
  - форматы `?format=mierus|mieru|singbox|mihomo|json` (плюс `?b64=1` для `mierus`);
  - автоматическая миграция колонки `sub_token` в SQLite и ротация токена (`POST /api/clients/:id/rotate-sub-token`);
  - отключённые или истёкшие клиенты мгновенно получают `403`.
- Новая вкладка **Подписка** в окне подключения с переключателем форматов, QR-кодом и кнопкой смены ссылки.

## [1.5.0] - 2026-12-24

### Added
- **Автосоздание интерфейса `ProxyN` на Keenetic / Netcraze через `ndmc`** (как в PhobosWG):
  - установщик автоматически находит свободный интерфейс `Proxy0–Proxy9`, создаёт SOCKS5-прокси с поддержкой UDP (`proxy socks5-udp`) на `127.0.0.1:<SOCKS_PORT>`, выставляет `ip global 1` и сохраняет конфигурацию (`system configuration save`);
  - при повторном запуске старый интерфейс `Deimos-*` пересоздаётся без дубликатов;
  - `/opt/deimos-client/uninstall.sh` автоматически удаляет созданный интерфейс `ProxyN` и сохраняет конфигурацию роутера.

## [1.4.2] - 2026-12-24

### Fixed
- **Совместимость установки на Keenetic / Entware и OpenWrt:**
  - бинарник `mieru` теперь ставится в **`/opt/deimos-client/mieru`** вместо `/usr/local/bin/mieru` (на Keenetic корневая ФС read-only и `/usr/local/bin` отсутствует); при наличии `/opt/bin` или `/usr/local/bin` создаётся симлинк;
  - init-скрипт Entware `/opt/etc/init.d/S99deimos-mieru` переписан без зависимости от `rc.func PREARGS` — корректно поддерживает `start|stop|restart|status`, PID-файл и лог `/opt/var/log/deimos-mieru.log`;
  - генерируемые команды установки/удаления в панели используют `| sh` (без `sudo`), чтобы работать на роутерах из коробки.

## [1.4.1] - 2026-12-24

### Added
- **Локальный скрипт удаления клиента `/opt/deimos-client/uninstall.sh`** (как в Phobos): автоматически сохраняется при установке клиента на Linux, OpenWrt и Keenetic, чтобы удалять службу и файлы одной командой без панели и токена.

## [1.4.0] - 2026-12-24

### Fixed
- **Критическое исправление квот `mita` (`users[].quotas`):** формат приведён к реальной схеме `enfein/mieru` v3.41.0 (`{ days: number, megabytes: number }`) вместо `{ limit, interval }`. Добавлена автоматическая миграция старого формата в `db/index.ts`.
- **Исправлена валидация `trafficPattern`, `mtu` и `password`** по исходникам `enfein/mieru` v3.41.0:
  - `tcpFragment.target`: `TCP_FRAGMENT_TARGET_FIRST_WRITE` | `TCP_FRAGMENT_TARGET_SESSION` (убран несуществующий `ALL_WRITES`);
  - `tcpFragment.maxSleepMs`: `0..100`, `minLen/maxLen`: `0..1024`, `maxFragments`: `0` или `2..16`;
  - `nonce.minLen/maxLen`: `0..12`;
  - `lowEntropy.mode`: добавлены `LOW_ENTROPY_MODE_40` и `LOW_ENTROPY_MODE_48`;
  - `mtu`: минимум поднят с `1200` до `1280` (реальный минимум `mita`);
  - `client.password`: максимум `64` байта (реальный лимит `mita`).
- **Mihomo / Clash Meta:** добавлен `udp: true` в генерируемый YAML, чтобы работали SOCKS5 UDP Associate запросы.

### Added
- **`mita get quotas`** в окне диагностики пресета (`PresetsView`).

## [1.3.2] - 2026-12-24

### Fixed
- **Умный редирект на домен сертификата при включении HTTPS:** `SetupWizard`, `SettingsView` и `PanelServer` (`308`-редирект) теперь проверяют `X509Certificate.checkHost` — если панель была открыта по IP, а сертификат выписан на домен (например, Let’s Encrypt), браузер автоматически перенаправляется на `https://<domain>:<port>/` вместо `https://<ip>:<port>/`.

## [1.3.1] - 2026-12-24

### Fixed
- **Монтирование TLS-каталогов как в PhobosWG:** в `docker-compose.yml` и `deploy.sh` добавлены read-only bind-монтирования `/etc/letsencrypt`, `/root/cert` и `/root/.acme.sh` (`create_host_path: true`), чтобы режим `custom-path` работал из коробки без ручной правки compose-файла.

## [1.3.0] - 2026-12-22

### Added
- **Полноценный `TCP + UDP` прямо при установке:** в мастере первого запуска (`SetupWizard`) и `/api/auth/setup` добавлен режим `BOTH` (`TCP + UDP`, выбран по умолчанию).
- **Шаблоны `trafficPattern` в один клик** в форме пресетов (`PresetsView`): `TCP Fragment`, `UDP Nonce` (`applyToAllUDPPacket: true` + `padding`), `TCP + UDP` (гибрид) и `Очистить`.
- Добавлены UDP-порты в `docker-compose.dev.yml`, подсказки файрвола в `deploy.sh`, таблицу портов в `README.md` и раздел про UDP в `docs/CLIENTS.md`.

## [1.2.0] - 2026-12-22

### Added
- **TLS как в PhobosWG (без рестарта контейнера):**
  - 4 режима: `HTTP (off)`, `self-signed` (RSA 2048, SAN с IP/DNS/`localhost`, автопродление за 30 дней), вставка PEM (`cert` + `key`) и пути к файлам на диске (`custom-path`, например Let’s Encrypt/Certbot) с автоматическим отслеживанием обновлений каждые 60 с.
  - Строгая валидация пары сертификат↔ключ (`X509Certificate.checkPrivateKey`).
  - Карточка активного сертификата в настройках (Subject, Issuer, срок действия, остаток дней, SAN, путь).
  - `PanelServer` с определением TLS по первому байту сокета (`0x16`), горячим обновлением через `setSecureContext` и `308`-редиректом с HTTP на HTTPS (кроме `/healthz`).
- **Двухшаговый мастер настройки (`SetupWizard`):** выбор режима TLS прямо при первом запуске панели.
- **Глобальные настройки по умолчанию для новых клиентов (`userconfig`):** срок действия (`дней`, `0` = бессрочно) и квоты трафика (`quotas`), автоматически подставляемые на бэкенде и в форме создания клиента.
- **Быстрые действия для пресетов:** `Сделать основным` (`/api/presets/:id/set-default`) и `Случайные порты` (`/api/presets/:id/regenerate-port`).
- **Версионность:** вывод текущей версии Deimos в `/healthz`, `/api/auth/status`, `/api/settings`, в боковой панели UI и в JSON-бэкапе; добавлен `CHANGELOG.md`.

## [1.1.0] - 2026-12-22

### Added
- Однострочная установка из готового мультиархитектурного образа `ghcr.io/vldslvshvchk/deimos:latest` (`deploy.sh`) и безопасное удаление (`destroy.sh` с подтверждением через `/dev/tty`).
- Автоматический подбор случайного свободного порта панели (`20000–60000`) в `deploy.sh` с возможностью переопределения через `PORT=...`.
- Дефолтный порт для ручного запуска/разработки изменён с `51832` на `9443`.

## [1.0.0] - 2026-12-22

### Added
- Первый релиз Deimos — self-hosted веб-панель управления Mieru (`mita`) на Express 5 + SQLite + React 19 + Tailwind CSS.
- Мульти-пресетный супервизор `mita` с горячей перезагрузкой (`mita reload`), авторестартом и диагностикой (`get metrics / users / connections`).
- Управление клиентами (сроки действия, квоты, смена пароля), экспорт `mierus://` + QR-код, JSON для `mieru` CLI, Mihomo/Clash YAML и одноразовые скрипты установки для Linux (`systemd`), OpenWrt (`procd`) и Keenetic (`Entware`).
- Авторизация с TOTP 2FA, живые логи, Prometheus `/metrics`, резервное копирование/восстановление JSON.
- GitHub Actions CI, публикация образов `linux/amd64` + `linux/arm64` в GHCR, Dependabot и защита ветки `main`.
