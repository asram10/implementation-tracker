#!/usr/bin/env sh
# Nightly backup for the Docker deployment: database dump + uploaded documents.
# Cron example (02:30 every night):  30 2 * * * /opt/implementation-tracker/deploy/backup.sh >> /var/log/tracker-backup.log 2>&1
# Keeps KEEP_DAYS days of backups (default 30). Copy backups/ off the server too.
set -e
cd "$(dirname "$0")/.."
KEEP_DAYS="${KEEP_DAYS:-30}"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="backups"
mkdir -p "$OUT"
docker compose exec -T db pg_dump -U tracker_app -d implementation_tracker -Fc > "$OUT/db-$STAMP.dump"
docker compose exec -T app tar -C /data -czf - uploads > "$OUT/uploads-$STAMP.tar.gz"
find "$OUT" -name 'db-*.dump' -mtime +"$KEEP_DAYS" -delete
find "$OUT" -name 'uploads-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
echo "$(date) backup done: $OUT/db-$STAMP.dump, $OUT/uploads-$STAMP.tar.gz"
# Restore:
#   docker compose exec -T db pg_restore -U tracker_app -d implementation_tracker --clean --if-exists < backups/db-XXXX.dump
#   docker compose exec -T app tar -C /data -xzf - < backups/uploads-XXXX.tar.gz
