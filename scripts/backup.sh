#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
mkdir -p backups
mkdir backups/.backup-lock || { echo 'A backup is already running' >&2; exit 1; }
trap 'rmdir backups/.backup-lock' EXIT
stamp=$(date -u +%Y%m%dT%H%M%SZ)
target="backups/finance-${stamp}-$$"
mkdir "${target}.partial"
docker compose exec -T db pg_dump -U finance -d finance -Fc > "${target}.partial/database.dump"
test -s "${target}.partial/database.dump"
docker compose exec -T db pg_restore --list < "${target}.partial/database.dump" > /dev/null
cp .env "${target}.partial/environment"
git rev-parse HEAD > "${target}.partial/revision"
(cd "${target}.partial" && sha256sum database.dump environment revision > SHA256SUMS)
mv "${target}.partial" "$target"
find backups -mindepth 1 -maxdepth 1 -type d -name 'finance-????????T??????Z-*' -mtime +13 -exec rm -rf -- {} +
printf 'Backup verified: %s\n' "$target"
