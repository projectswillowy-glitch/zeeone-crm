#!/bin/bash
set -euo pipefail
umask 077
cd /opt/zeeone-crm/source

exec 9>../.deploy.lock
flock -n 9 || { echo 'A CRM deployment is already running.' >&2; exit 1; }
work=$(mktemp -d /opt/zeeone-crm/.release.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
export DOCKER_CONFIG="$work"
compose() { sh deploy/nginx-compose.sh "$@"; }

[[ -s .env.backend-https ]] || { echo 'Missing HTTPS backend settings.' >&2; exit 1; }
domain=$(sed -n 's/^CRM_DOMAIN=//p' ../.env.https)
[[ "$domain" =~ ^[a-zA-Z0-9.-]+$ ]] || { echo 'Invalid CRM_DOMAIN.' >&2; exit 1; }

if [[ ${1:-} == rollback ]]; then
    cp ../.env.images.previous "$work/candidate"
else
    # The forced SSH command receives only digests, the actor, and a read-only job token.
    read -r backend
    read -r frontend
    read -r actor
    for digest in "$backend" "$frontend"; do
        [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo 'Invalid image digest.' >&2; exit 1; }
    done
    [[ "$actor" =~ ^[a-zA-Z0-9_-]+(\[bot\])?$ ]] || exit 1
    docker login ghcr.io --username "$actor" --password-stdin
    registry=ghcr.io/projectswillowy-glitch/zeeone-crm
    printf 'CRM_BACKEND_IMAGE=%s\nCRM_FRONTEND_IMAGE=%s\n' \
        "$registry-backend@$backend" "$registry-frontend@$frontend" > "$work/candidate"
    CRM_IMAGE_FILE="$work/candidate" compose pull backend frontend
fi

# The first deployment starts from the two locally built VPS images.
if [[ -s ../.env.images ]]; then
    cp ../.env.images "$work/current"
else
    for app in backend frontend; do
        container=$(compose ps -q "$app")
        id=$(docker inspect --format '{{.Image}}' "$container")
        ref="zeeone-crm-$app:before-ci"
        docker image tag "$id" "$ref"
        printf 'CRM_%s_IMAGE=%s\n' "${app^^}" "$ref" >> "$work/current"
    done
fi

activate() {
    CRM_IMAGE_FILE="$1" compose up -d --no-deps --no-build --pull never \
        --wait --wait-timeout 150 backend frontend || return 1

    # Nginx caches Docker DNS for up to 10 seconds after a container is replaced.
    local url="https://$domain" status
    local -a check=(curl --silent --show-error --max-time 10 --retry 5 --retry-delay 3
        --resolve "$domain:443:127.0.0.1")
    "${check[@]}" --fail --output /dev/null "$url/login" || return 1
    status=$("${check[@]}" -o "$work/probe" -w '%{http_code}' "$url/api/v1/enquiries") || return 1
    [[ "$status" == 401 ]] && grep -q 'Authentication token missing' "$work/probe"
}

if ! activate "$work/candidate"; then
    echo 'Health checks failed. Restoring the previous application images.' >&2
    activate "$work/current" || { echo 'Rollback failed. Check the VPS containers.' >&2; exit 1; }
    echo 'Previous release restored.' >&2
    exit 1
fi

mv "$work/current" ../.env.images.previous
mv "$work/candidate" ../.env.images
echo "HTTPS login and API checks passed for $domain."
cat ../.env.images
