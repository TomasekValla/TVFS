#!/bin/sh
# Creates the data folders, gives them to the unprivileged node user and starts TVFS as that user.
# With arguments it runs those instead, e.g. `docker compose run --rm backend node scripts/add-user.js Alice 3`.
set -e
for d in /data /data/state /data/state/sessions /data/web /data/web/files /data/protected /data/chunks; do
    mkdir -p "$d"
    chown node:node "$d"
done
[ $# -gt 0 ] && exec su-exec node "$@"
exec su-exec node node /app/index.js
