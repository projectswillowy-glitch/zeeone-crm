#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
release=${CRM_IMAGE_FILE:-../.env.images}
if [ -f "$release" ]; then
    set -- --env-file "$release" -f compose.images.yaml "$@"
fi

exec docker compose --env-file ../.env --env-file ../.env.https \
    -f compose.yaml -f compose.backend-test.yaml -f compose.frontend-test.yaml \
    -f compose.https.yaml "$@"
