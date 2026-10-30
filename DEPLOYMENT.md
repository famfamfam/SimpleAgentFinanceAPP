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

## Первый запуск и обновления

GitHub Actions запускает проверки. Автоматической доставки на сервер пока нет.

```sh
cd /opt/finance
sh scripts/update.sh
```

При первом запуске скрипт соберет образ с Git-ревизией, поднимет PostgreSQL и Redis,
сохранит дамп, применит миграции и запустит API. После успешной проверки здоровья
он запишет `APP_IMAGE` и `APP_VERSION` в `.env`.

Для обновления получите нужный коммит в этом же каталоге и повторите команду.
Рабочее дерево должно быть чистым; локальные настройки хранятся в исключенных
из Git файлах. Не удаляйте тома: `docker compose down -v` удаляет данные.

```sh
docker compose ps
docker compose exec -T api /finance healthcheck
curl --fail http://127.0.0.1:18080/api/version
```

Последняя команда подходит для loopback-варианта. Проверьте также внешний HTTPS-адрес,
вход, синхронизацию и обновление установленной PWA.

Чтобы собирать вне сервера, используйте `--build-arg APP_VERSION=$(git rev-parse --short HEAD)`,
перенесите образ через `docker save` / `docker load` и выполните:

```sh
PREBUILT_IMAGE=financeapp:НУЖНЫЙ_ТЕГ sh scripts/update.sh
```

Метка должна соответствовать чистому серверному Git checkout, архитектура — серверу.
Обычный `docker compose up --build` без метки создает образ `dev`, для которого нельзя
подготовить восстанавливаемый пакет Hestia.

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

Ключ OpenRouter остается на backend. Маршруты выбираются по цене с требованием FP8
и `data_collection=deny`. Потолок стоимости — $0.20/$0.40 за миллион входных/выходных
токенов. При отсутствии подходящего провайдера запрос завершается ошибкой.

Разрешены два одновременных запроса; один ограничен 70 секундами. Есть лимиты
100 запросов на пользователя и 1000 на сервер за 24 часа. Перед вызовом резервируется
$0.25 общего суточного бюджета; после ответа учитывается стоимость провайдера.
Если стоимость неизвестна, резерв сохраняется до конца суток UTC.

Redis сохраняет лимиты на диск. В кабинете провайдера можно задать отдельный лимит
расходов. Платные вызовы не нужны для обычного CI.
