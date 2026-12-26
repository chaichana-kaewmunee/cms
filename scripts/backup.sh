#!/usr/bin/env bash
set -euo pipefail

: "${OWNER_DATABASE_URL:?OWNER_DATABASE_URL must be set to the cms_owner DSN}"
: "${BACKUP_DIR:?BACKUP_DIR must be set}"
: "${BACKUP_RETENTION_DAYS:=14}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET="$BACKUP_DIR/secure_cms_${STAMP}.dump"

pg_dump "$OWNER_DATABASE_URL" --format=custom --no-owner --no-acl --file="$TARGET"
if [ ! -s "$TARGET" ]; then
  rm -f "$TARGET"
  echo "Backup failed: empty dump" >&2
  exit 1
fi

find "$BACKUP_DIR" -maxdepth 1 -name 'secure_cms_*.dump' -type f \
  -mtime "+${BACKUP_RETENTION_DAYS}" -delete
echo "Backup completed: $TARGET"
