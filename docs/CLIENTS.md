# Подключение клиентов к Deimos

У протокола Mieru (SOCKS5/HTTP поверх TCP или UDP с XChaCha20-Poly1305) широкая экосистема готовых клиентов. В карточке клиента нажмите **Подключение**, чтобы получить любой из форматов.

## 1. Ссылка `mierus://` и QR-код

Поддерживается приложениями:
- **Karing** (iOS / Android / Windows / macOS)
- **Exclave** (Android)
- **husi** + плагин mieru (Android)
- CLI проверка: `mieru explain config "<mierus://...>"`

> Примечание: формат `mierus://` — это официальная «простая» ссылка обмена (не включает локальные порты вроде `socks5Port`). Для полной репликации клиента `mieru` на новом устройстве используйте вкладку **JSON (mieru CLI)**.

## 2. Официальный `mieru` CLI (Linux / macOS / Windows)

Скачайте `.json` из вкладки **JSON (mieru CLI)** и выполните:

```bash
mieru apply config deimos-default-client.json
mieru start
```

Локальные порты по умолчанию:
- SOCKS5: `127.0.0.1:1080`
- HTTP proxy: `127.0.0.1:8080`

## 3. Mihomo / Clash Meta

Скопируйте YAML-блок из вкладки **Mihomo / Clash** в секцию `proxies:` вашего профиля (Clash Verge, FlClash, Clash Nyanpasu, OpenClash). Если у пресета несколько привязок портов (`portBindings`, например и `TCP`, и `UDP`), Deimos автоматически создаст отдельный узел на каждую привязку.

## Использование UDP

В Mieru транспорт **UDP** отлично работает в одном пресете вместе с **TCP** (или в отдельном UDP-пресете):
- в мастере первого запуска можно сразу выбрать **`TCP + UDP`**;
- на сервере не забудьте открыть выбранный UDP-диапазон в файрволе (например, `ufw allow 2012:2022/udp`);
- в настройках пресета есть готовые шаблоны `trafficPattern` (**`UDP Nonce`** и **`TCP + UDP`**) с `applyToAllUDPPacket: true` и `padding`, которые автоматически попадают и в серверный конфиг `mita`, и в клиентский JSON для `mieru` CLI.

## 4. Однострочная установка на Linux / OpenWrt / Keenetic

Во вкладке **Установка** нажмите **Сгенерировать команду** (токен действует 10 минут) и выполните её на устройстве от `root`.

Скрипт:
- автоматически определяет платформу: Linux (`systemd`), OpenWrt/ImmortalWrt (`procd`) или Keenetic/Netcraze (`Entware`);
- для `amd64` и `arm64` скачивает официальный релиз `mieru` с GitHub;
- сохраняет локальный скрипт удаления **`/opt/deimos-client/uninstall.sh`** (как `phobos-uninstall.sh` в Phobos — достаточно запустить его в любой момент без обращения к панели);
- для роутерных архитектур (`mips`, `mipsel`, `armv7`) официального tarball в релизах `enfein/mieru` нет — скрипт выводит инструкцию по кросс-компиляции на Go или импорту ссылки в Mihomo/OpenClash/PassWall.
