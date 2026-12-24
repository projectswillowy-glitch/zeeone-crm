#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
exec docker compose --env-file ../.env --env-file ../.env.https \
    -f compose.yaml -f compose.backend-test.yaml -f compose.frontend-test.yaml \
    -f compose.https.yaml "$@"
