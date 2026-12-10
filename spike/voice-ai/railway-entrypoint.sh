#!/bin/sh
set -eu

if [ "${RAILWAY_PROJECT_ID:-}" = ef724dec-f708-42cd-bfb2-e130b9057705 ] &&
    [ "${RAILWAY_ENVIRONMENT_ID:-}" = df9c91db-3924-4fe5-99a5-730903ee40db ] &&
    [ "${RAILWAY_SERVICE_ID:-}" = 67846a42-bd73-450e-8805-5ba9d53fab9e ] &&
    [ "${RAILWAY_VOLUME_MOUNT_PATH:-}" = /data ]; then
    chown node:node /data
    chmod 0700 /data
fi

exec gosu node "$@"
