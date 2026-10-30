#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
test -f .env || { echo 'Create .env before deploying' >&2; exit 1; }
mkdir -p backups
mkdir backups/.maintenance-lock || { echo 'An update or backup is running; check backups/.maintenance-lock' >&2; exit 1; }
trap 'rmdir backups/.maintenance-lock' EXIT
test -z "$(git status --porcelain)" || { echo 'Commit or remove uncommitted files before deploying' >&2; exit 1; }
container=$(docker compose ps -q api)
previous=not-started
if test -n "$container"; then previous=$(docker inspect --format '{{.Image}}' "$container"); fi
revision=$(git rev-parse --short HEAD)
stamp=$(date -u +%Y%m%d-%H%M%S)
export APP_VERSION="$revision"
export APP_IMAGE="financeapp:${revision}-${stamp}"
if test -n "${PREBUILT_IMAGE:-}"; then
    export APP_IMAGE="$PREBUILT_IMAGE"
    built_revision=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$APP_IMAGE")
    test "$built_revision" = "$revision" || { echo 'Prebuilt image does not match this Git checkout' >&2; exit 1; }
else
    docker compose build api
fi
if test -z "$container"; then docker compose up -d --wait db redis; fi
backup="backups/finance-${stamp}.dump"
docker compose exec -T db pg_dump -U finance -d finance -Fc -f "/tmp/finance-${stamp}.dump"
docker compose exec -T db pg_restore --list "/tmp/finance-${stamp}.dump" > /dev/null
docker compose cp "db:/tmp/finance-${stamp}.dump" "$backup"
docker compose exec -T db rm "/tmp/finance-${stamp}.dump"
test -s "$backup"
printf 'previous_image=%s\nimage=%s\nbackup=%s\nversion=%s\n' "$previous" "$APP_IMAGE" "$backup" "$revision" > "backups/update-${stamp}.txt"
# Failed migrations leave the current API running and do not change database data.
docker compose run --rm --no-deps api migrate
docker compose up -d --no-deps --no-build --wait --wait-timeout 90 api
awk '!/^(APP_IMAGE|APP_VERSION)=/' .env > .env.next
printf 'APP_IMAGE=%s\nAPP_VERSION=%s\n' "$APP_IMAGE" "$APP_VERSION" >> .env.next
mv .env.next .env
printf 'Updated to %s. Database backup: %s\n' "$revision" "$backup"
