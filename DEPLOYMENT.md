# Развертывание

Нужны Linux, Git, Docker Engine и Docker Compose v2. Для production используйте
отдельный каталог `/opt/finance`, HTTPS и закоммиченную версию кода. Проверьте, что
имя проекта `finance`, имена сетей и томов, выбранный порт не заняты другой установкой.

## Переменные

Скопируйте репозиторий в `/opt/finance`. Затем от root:

```sh
cd /opt/finance
chmod 700 /opt/finance
cp .env.example .env
chmod 600 .env
```

Заполните `.env`. Рабочие значения не храните в Git.

| Переменная | Значение |
| --- | --- |
| `APP_SECRET` | Случайный секрет от 32 символов; сохраняйте при обновлениях |
| `POSTGRES_PASSWORD` | Отдельный случайный пароль; удобно использовать 64 hex-символа |
| `REGISTRATION_PASSWORD` | Пароль для регистрации новых пользователей |
| `API_PORT` | Свободный loopback-порт, по умолчанию `18080` |
| `PUBLIC_URL` | Внешний HTTPS-адрес без пути, например `https://finance.example.org` |
| `OPENROUTER_API_KEY` | Ключ провайдера; можно оставить пустым без AI |
| `OPENROUTER_MODEL` | По умолчанию `xiaomi/mimo-v2.6-flash` |
| `AI_DAILY_BUDGET_USD` | Общий бюджет AI по суткам UTC, по умолчанию `1.00` |
| `APP_IMAGE`, `APP_VERSION` | Заполняет скрипт развертывания |

Для генерации секретов подходит `openssl rand -hex 32`. Пароль уже созданной БД
не меняется от редактирования `POSTGRES_PASSWORD`: его нужно согласованно изменить
в PostgreSQL и `.env`.

## HTTPS за существующим proxy

Выберите один вариант до первого запуска.

**Nginx на хосте, в том числе Hestia:**

```dotenv
COMPOSE_FILE=compose.yaml:deploy/compose.hestia.yaml
PUBLIC_URL=https://finance.example.org
API_PORT=18080
```

API публикуется только на `127.0.0.1:18080`; PostgreSQL и Redis с хоста недоступны.
Proxy направляет запросы на API и передает `Host`, `X-Forwarded-Proto`,
`X-Forwarded-For`. Для Hestia установите отдельный шаблон:

```sh
sed 's/__FINANCE_PORT__/18080/g' deploy/hestia/finance.tpl > /usr/local/hestia/data/templates/web/nginx/finance-18080.tpl
sed 's/__FINANCE_PORT__/18080/g' deploy/hestia/finance.stpl > /usr/local/hestia/data/templates/web/nginx/finance-18080.stpl
```

Создайте DNS-запись и домен, выпустите TLS-сертификат, назначьте `finance-18080`
только этому домену. Проверьте `nginx -t`, затем выполните reload.
Общие шаблоны и домены других сайтов менять не нужно.

**Proxy в Docker:**

```dotenv
COMPOSE_FILE=compose.yaml:deploy/compose.production.yaml
PROXY_NETWORK=edge
PUBLIC_URL=https://finance.example.org
```

Сеть `edge` должна существовать. API доступен proxy как `api:8080` внутри сети;
порт на хост не публикуется. Если в этой сети уже есть другой `api`, задайте
уникальный сетевой alias. Домен и TLS настройте в своем proxy.

Оба override-файла включают secure cookies и доверие заголовкам proxy.
Не открывайте API во внешнюю сеть при `TRUST_PROXY=true`. Профиль `https`
с локальным Caddy предназначен для тестирования телефонов и здесь не нужен.

## Сборка релиза на ПК

GitHub и registry для сборки и доставки не требуются. Из проверенного, закоммиченного
рабочего дерева запустите на Windows:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Build-Release.ps1
```

Результат — `releases/finance-release.tar.gz` для Linux/amd64. Внутри готовый образ,
исходники в Git-bundle, установщик и контрольные суммы. `.env`, локальные документы
и данные книг в пакет не входят. На сервере сборка не выполняется.

## Первый запуск и обновления

Для новой установки можно получить исходники из пакета:
`git clone /путь/к/распаковке/project.bundle /opt/finance`, затем заполнить `.env`
по первому разделу. Для существующей установки сохраняйте прежний `.env` и тома.

Передайте архив через SCP в `/opt/finance/tmp/finance-release.tar.gz`, затем на сервере:

```sh
(
set -eu
cd /opt/finance
mkdir -p tmp/release
tar -xzf tmp/finance-release.tar.gz -C tmp/release
sh tmp/release/install.sh /opt/finance
)
```

Установщик проверит контрольные суммы, обновит исходники, загрузит образ, сохранит
дамп БД, применит миграции и заменит API. После проверки здоровья он сохранит образ
в `.env` и удалит временный `image.tar`. Каталог распаковки и загружаемый архив
переиспользуются, поэтому новые копии пакетов на сервере не накапливаются.

После успеха остаются текущий и предыдущий успешный образы Finance. Образы,
используемые другими контейнерами или имеющие чужие теги, сохраняются.
Повторная установка того же образа не вытесняет предыдущую версию из хранения.

```sh
docker compose ps
docker compose exec -T api /finance healthcheck
curl --fail http://127.0.0.1:18080/api/version
```

Последняя команда подходит для loopback-варианта. Проверьте также внешний HTTPS-адрес,
вход и синхронизацию. При изменении интерфейса новая версия PWA загружается через
Service Worker; порядок применения описан в GUIDE.md.

Для локальной сборки непосредственно на Linux остается `sh scripts/update.sh`.
Рабочее дерево должно быть чистым. GitHub Actions выполняет CI, но серверный
установщик от него не зависит. Автоматической доставки на сервер нет.

## Место на диске

После успешного релиза `scripts/cleanup.sh` удаляет лишние образы Finance и завершенные
одноразовые API-контейнеры проекта. Также сохраняются пять последних дампов перед
обновлением с соответствующими `update-*.txt`. Ручные дампы и ежедневные копии
этот скрипт не удаляет; ежедневные копии хранятся 14 дней. Тома не удаляются.
В Compose логи ограничены тремя файлами по 10 МБ на контейнер. Для уже созданных
контейнеров это правило применяется при их пересоздании.

Готовый образ не создает сборочный кэш на сервере. Для существующего общего кэша
Docker есть отдельный необязательный таймер:

```sh
install -m 644 deploy/docker-build-cache.service deploy/docker-build-cache.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now docker-build-cache.timer
systemctl start docker-build-cache.service
```

Он ежедневно удаляет неиспользуемый **сборочный кэш всего Docker-хоста** с ориентиром
на 5 ГБ. Рабочие контейнеры, образы и тома не удаляются; последующие сборки других
проектов могут заново загрузить зависимости. Это цель очистки, не жесткая квота диска:
занятый текущей сборкой кэш остается до ее завершения.

Состояние диска: `docker system df`. Общий `docker system prune -a --volumes`
для такой установки не используйте.

## Ошибки обновления

Перед миграциями сохраняется дамп; прежний image ID записывается в `backups/`.
Миграции выполняются одной транзакцией. При их ошибке замена API не начинается.
Ошибка запуска API не откатывает успешные SQL-миграции автоматически.

Сначала изучите `docker compose logs --tail 100 api` и журнал обновления.
Возврат прежнего образа допустим только при совместимой схеме. Восстановление БД —
отдельная операция с сохранением текущей копии и проверкой выбранного дампа.

Обновление и ежедневный снимок используют `backups/.maintenance-lock`.
После аварийного завершения убедитесь, что процессов обновления и бэкапа нет,
и только затем удаляйте оставшийся пустой каталог блокировки.

## Ежедневные резервные копии

```sh
install -d -m 700 /opt/finance/backups
install -m 644 deploy/finance-backup.service deploy/finance-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now finance-backup.timer
systemctl start finance-backup.service
```

Каталог создается до старта службы: он нужен для `ReadWritePaths` в systemd.
Таймер запускается в 02:00 UTC с задержкой до пяти минут.

```sh
systemctl status finance-backup.service
systemctl list-timers finance-backup.timer
journalctl -u finance-backup.service --since today
```

Снимок содержит дамп PostgreSQL, `.env`, ревизии исходников и работающего API,
контрольные суммы. Ежедневные снимки хранятся 14 суток. Дампы обновлений
автоматически не удаляются. Redis не копируется: после восстановления счетчики
попыток и AI начинаются заново.

Ручной снимок: `sh scripts/backup.sh`. Дамп и `.env` содержат закрытые данные.
Копия на том же диске не защищает от потери сервера; нужны внешнее хранилище
и проверка восстановления.

## Включение в бэкап Hestia

Hestia сама не копирует PostgreSQL из Docker. После снимка дополнительная команда
публикует `/home/ИМЯ/.finance-backup/finance-latest.tar`. Hestia включает пакет
в User Directories выбранного пользователя. Права каталога — root:700, пакета — 600;
в веб-каталогах их нет.

Замените `financeuser` именем существующего пользователя Hestia. В исключения
User Directories добавьте **только** `.finance-backup/.incoming`, сохранив остальные
правила. Сам `.finance-backup` и весь раздел User Directories исключать нельзя.
После установки базовой службы и таймера выполните от root из `/opt/finance`:

```sh
hestia_user=financeuser
install -d -m 700 "/home/$hestia_user/.finance-backup"
install -d -m 755 /etc/systemd/system/finance-backup.service.d
sed "s/__HESTIA_USER__/$hestia_user/g" deploy/finance-backup-hestia.conf > /etc/systemd/system/finance-backup.service.d/hestia.conf
chmod 644 /etc/systemd/system/finance-backup.service.d/hestia.conf
systemctl daemon-reload
systemctl start finance-backup.service
```

Планируйте бэкап Hestia после публикации. Перед ручным архивом Hestia запускайте
`systemctl start finance-backup.service`. Проверьте, что свежий архив содержит пакет
и отправляется во внешнее хранилище; настройте уведомления об ошибках.

Порядок восстановления — в [deploy/RESTORE.md](deploy/RESTORE.md). Пакет содержит
Git-bundle, поэтому доступ к GitHub для восстановления не нужен. Неотправленные
данные браузеров в серверный бэкап не входят.

## Помощник и бюджет

Миграция `0002_chat.sql` добавляет личную историю и аудио в PostgreSQL: они входят
в обычный дамп. Для обновления до 0.5 сначала установите совместимый backend 0.4.6.
Оставьте его образ для отката: 0.4.5 не запускается со схемой `0002`.
Сам откат интерфейса не требует восстановления старого дампа поверх новых операций.

Для AI задайте `OPENROUTER_API_KEY` и `AI_DAILY_BUDGET_USD`. Backend ограничивает
частоту, параллельность и время запросов. Перед каждым вызовом резервируется $0.25
суточного бюджета; после ответа учитывается стоимость провайдера. При неизвестной
стоимости резерв сохраняется до конца суток UTC.

Настройки маршрутизации и ограничений находятся в `backend/assistant.go` и
`backend/ai_budget.go`. Дополнительный лимит расходов можно задать в кабинете провайдера.
