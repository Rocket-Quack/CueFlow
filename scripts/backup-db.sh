#!/bin/sh
set -eu
umask 077

mkdir -p /backups
chmod 700 /backups
temporary=''
trap '[ -z "$temporary" ] || rm -f "$temporary"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

backup_once() {
  # -mtime rounds down to days: +6 matches files at least seven days old.
  find /backups -maxdepth 1 -type f -name 'cueflow-*.dump' -mtime +6 -print -delete
  temporary=$(mktemp "/backups/.cueflow-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
  if pg_dump --format=custom --no-owner --no-acl --file="$temporary" && pg_restore --list "$temporary" >/dev/null; then
    destination="/backups/$(basename "$temporary" | cut -c 2-).dump"
    mv "$temporary" "$destination"
    temporary=''
    printf '%s Backup created: %s\n' "$(date -u +%FT%TZ)" "$destination"
  else
    rm -f "$temporary"
    temporary=''
    printf '%s ERROR: database backup failed\n' "$(date -u +%FT%TZ)" >&2
    return 1
  fi
}

if [ "${1:-}" = 'once' ]; then
  backup_once
  exit
fi

while :; do
  if /bin/sh "$0" once; then
    :
  else
    printf '%s ERROR: scheduled backup did not complete\n' "$(date -u +%FT%TZ)" >&2
  fi
  now=$(date -u +%s)
  # UTC has no daylight-saving changes. Run again at the next UTC midnight.
  sleep "$((86400 - now % 86400))" &
  wait "$!"
done
