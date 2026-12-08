#!/usr/bin/env bash
set -euo pipefail

# Oracle Cloud Ubuntu 22.04/24.04 Bootstrap Script for 1TopupZone
# Usage: sudo bash deploy/oracle/setup-oracle.sh [domain_or_empty]

DOMAIN="${1:-}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUN_USER="${SUDO_USER:-$USER}"

export DEBIAN_FRONTEND=noninteractive

echo "==> [0/6] Ensuring swap space on low-memory VMs (<2GB RAM)..."
TOTAL_MEM_MB="$(free -m | awk '/^Mem:/ {print $2}')"
if [ -n "$TOTAL_MEM_MB" ] && [ "$TOTAL_MEM_MB" -lt 1800 ] && [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> [1/6] Installing Node.js 20 LTS, PM2, Caddy, and firewall utilities..."
apt-get update -y
apt-get install -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" \
  curl gnupg ca-certificates debian-keyring debian-archive-keyring apt-transport-https iptables-persistent

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

npm install -g pm2

if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  apt-get update -y
  apt-get install -y caddy
fi

echo "==> [2/6] Opening HTTP (80) and HTTPS (443) in Oracle Ubuntu iptables & ufw..."
iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT || true
iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT || true
netfilter-persistent save || true

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow 22/tcp || true
  ufw allow 80/tcp || true
  ufw allow 443/tcp || true
fi

echo "==> [3/6] Installing Node dependencies and building React frontend..."
cd "$APP_DIR"
sudo -u "$RUN_USER" npm ci --omit=dev || sudo -u "$RUN_USER" npm install --omit=dev
sudo -u "$RUN_USER" npm run build

echo "==> [4/6] Configuring Caddy reverse proxy..."
if [ -n "$DOMAIN" ]; then
  cat >/etc/caddy/Caddyfile <<EOF
${DOMAIN}, www.${DOMAIN} {
    encode gzip zstd

    reverse_proxy 127.0.0.1:3000 {
        header_up Host {host}
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-For {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
}
EOF
else
  cat >/etc/caddy/Caddyfile <<'EOF'
:80 {
    encode gzip zstd

    reverse_proxy 127.0.0.1:3000 {
        header_up Host {host}
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-For {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
}
EOF
fi
systemctl enable caddy
systemctl restart caddy

echo "==> [5/6] Starting 1TopupZone with PM2..."
sudo -u "$RUN_USER" pm2 start "$APP_DIR/ecosystem.config.cjs" --env production || sudo -u "$RUN_USER" pm2 reload "$APP_DIR/ecosystem.config.cjs" --env production --update-env
sudo -u "$RUN_USER" pm2 save

echo "==> [6/6] Enabling PM2 boot startup..."
env PATH="$PATH:/usr/bin" pm2 startup systemd -u "$RUN_USER" --hp "$(eval echo ~"$RUN_USER")" || true

echo ""
echo "Oracle Cloud setup complete!"
echo "Verify local health: curl http://127.0.0.1:3000/healthz"
echo "Reminder: Open ports 80 & 443 in OCI Console -> VCN -> Security Lists -> Ingress Rules,"
echo "and whitelist this VM's Public IP in MongoDB Atlas and Topix Console."
