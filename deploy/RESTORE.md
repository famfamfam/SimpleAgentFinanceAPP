# Восстановление Finance из бэкапа Hestia

В архиве пользователя Hestia раздел User Directories содержит `.finance-backup`.
Внутри — `finance-latest.tar`: дамп PostgreSQL, серверный `.env`, Git-bundle,
ревизии исходников и работающего приложения, контрольные суммы и эта инструкция.
Файл содержит пароли и данные книг. Держите его вне веб-каталогов.

## Проверка пакета

Восстановите только каталог `.finance-backup` через Hestia или извлеките его
из скачанного архива. Не восстанавливайте всего пользователя поверх работающего
сервера ради одного приложения: у него могут быть другие сайты.

```sh
umask 077
work=$(mktemp -d)
tar -xf /home/zhozho/.finance-backup/finance-latest.tar -C "$work"
cd "$work"
sha256sum -c SHA256SUMS
```

Все проверки должны завершиться с `OK`. Для проверки дампа без запуска приложения:
`pg_restore --list "$work/database.dump" > /dev/null` — нужен PostgreSQL 17 или новее.

## Восстановление на новом сервере

Команды ниже рассчитаны на новый каталог `/opt/finance` и пустую БД.
Если приложение уже работает, сначала сохраните его отдельный бэкап.
Эти команды не объединяют книги и не подходят для импорта в существующую БД.

Нужны Git, Docker и Compose. Проверьте, что имена проекта `finance` и порт из `.env`
не заняты другим приложением.

```sh
git clone "$work/project.bundle" /opt/finance
cd /opt/finance
chmod 700 /opt/finance
git checkout --detach "$(cat "$work/runtime-revision")"
install -m 600 "$work/environment" .env
docker compose build api
docker compose up -d --wait db redis
docker compose exec -T db pg_restore -U finance -d finance --exit-on-error < "$work/database.dump"
docker compose up -d --no-build --wait api
docker compose exec -T api /finance healthcheck
```

Работающий образ собран из записанной в пакете ревизии. Не запускайте API до
восстановления дампа: иначе он сам создаст таблицы в пустой БД.
Redis запускается пустым: история и пользователи хранятся в PostgreSQL,
а счетчики попыток и расходов AI сбросятся.

## Домен и новые бэкапы

Восстановите домен через Hestia. Если шаблона `finance-18080` нет, установите его
из `deploy/hestia/finance.tpl` и `.stpl`, заменив `__FINANCE_PORT__` портом из `.env`.
Назначьте шаблон только домену приложения, проверьте `nginx -t`, затем выполните reload.
Подробности есть в README, раздел «Размещение за Hestia/nginx».

Ревизия `revision` может быть новее `runtime-revision`: она содержит скрипты бэкапа
и документацию, не требующие пересборки приложения. Чтобы вернуть и эти файлы:

До запуска службы добавьте в исключения User Directories пользователя Hestia
только `.finance-backup/.incoming`. Это временный файл до атомарной замены готового
пакета. Сам каталог `.finance-backup` и все User Directories исключать нельзя.
Сохраните остальные правила; путь добавляется через панель или
`v-update-user-backup-exclusions`.

```sh
git checkout --detach "$(cat "$work/revision")"
install -d -m 700 /home/zhozho/.finance-backup
install -d -m 755 /etc/systemd/system/finance-backup.service.d
install -m 644 deploy/finance-backup.service deploy/finance-backup.timer /etc/systemd/system/
install -m 644 deploy/finance-backup-hestia.conf /etc/systemd/system/finance-backup.service.d/hestia.conf
systemctl daemon-reload
systemctl enable --now finance-backup.timer
systemctl start finance-backup.service
```

Для другого пользователя Hestia замените `zhozho` в drop-in и пути каталога.
Проверьте вход по личному ключу, книги и состав следующего архива Hestia.
До окончания проверки исходный архив не удаляйте.
