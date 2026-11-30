#!/bin/sh
# Run Discern as PUID:PGID so the files it writes in your music folders belong to you.
set -e

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "$(id -u)" = "0" ]; then
    mkdir -p /config
    # Only the config folder is handed over; the music folders are never chowned.
    chown "$PUID:$PGID" /config
    exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups -- "$@"
fi
exec "$@"
