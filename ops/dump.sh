#!/bin/sh
# Run on a separate, encrypted backup host. Set PG* or PGSERVICE, never a browser key.
set -eu
umask 077
: "${BACKUP_DIR:?Set BACKUP_DIR to an external backup directory}"
mkdir -p "$BACKUP_DIR"
cd "$BACKUP_DIR"
out=cafe-$(date -u +%Y%m%dT%H%M%SZ).dump
test ! -e "$out"
trap 'rm -f "$out.tmp"' EXIT
pg_dump --format=custom --schema=cafe --no-owner --file="$out.tmp"
pg_restore --list "$out.tmp" >/dev/null
mv "$out.tmp" "$out"
sha256sum "$out" > "$out.sha256"
printf '%s\n' "$out"
