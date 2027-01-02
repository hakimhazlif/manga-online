#!/usr/bin/env sh

set -euo pipefail
umask 077

BACKUP_DIR="$HOME/var/backups/manga-online"
LOG_DIR="$HOME/var/logs/manga-online"
LOG_FILE="$LOG_DIR/backup.log"

mkdir -p "$BACKUP_DIR" "$LOG_DIR"


FILE="$BACKUP_DIR/db_$(date +%F-%H%M).dump"

if dc exec -T postgres sh -c \
  'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$FILE"; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] SUCCESS: Backup created: $FILE" >> "$LOG_FILE"
else
    rm -f "$FILE"
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] ERROR: Database backup failed." >> "$LOG_FILE"
    exit 1
fi