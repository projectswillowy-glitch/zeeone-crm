#!/bin/bash
set -euo pipefail
cd /opt/zeeone-crm/source

key_file=${1:?Supply the path to the GitHub Actions public key}
ssh-keygen -lf "$key_file"
read -r type key comment < "$key_file"
[[ "$type" == ssh-ed25519 && "$key" =~ ^[A-Za-z0-9+/=]+$ ]] || exit 1

if ! id crm-deploy >/dev/null 2>&1; then
    useradd --system --create-home --home-dir /var/lib/zeeone-deploy --shell /bin/sh crm-deploy
fi
[[ "$(getent passwd crm-deploy | cut -d: -f6)" == /var/lib/zeeone-deploy ]] || {
    echo 'An existing crm-deploy account has a different home directory.' >&2
    exit 1
}

install -o root -g root -m 755 deploy/vps-deploy.sh /usr/local/sbin/zeeone-deploy
rule=$(mktemp)
trap 'rm -f "$rule"' EXIT
printf '%s\n' 'crm-deploy ALL=(root) NOPASSWD: /usr/local/sbin/zeeone-deploy ""' > "$rule"
visudo -cf "$rule"
install -o root -g root -m 440 "$rule" /etc/sudoers.d/zeeone-deploy

# Only the deployment helper can be run with this key, with no shell or forwarding.
install -d -m 700 -o crm-deploy -g crm-deploy /var/lib/zeeone-deploy/.ssh
printf 'restrict,command="/usr/bin/sudo -n /usr/local/sbin/zeeone-deploy" %s %s\n' \
    "$type" "$key" > /var/lib/zeeone-deploy/.ssh/authorized_keys
chown crm-deploy:crm-deploy /var/lib/zeeone-deploy/.ssh/authorized_keys
chmod 600 /var/lib/zeeone-deploy/.ssh/authorized_keys

echo 'Use this public host key for VPS_HOST_KEY:'
cut -d ' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub
