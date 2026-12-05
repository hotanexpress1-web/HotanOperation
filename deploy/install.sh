#!/usr/bin/env bash
# تثبيت مدير الإعلانات على سيرفر Ubuntu (DigitalOcean)
# الاستخدام:  sudo bash deploy/install.sh ads.yourdomain.com
set -euo pipefail
DOMAIN="${1:?اكتب الدومين: sudo bash deploy/install.sh ads.example.com}"
APP_DIR=/opt/ads-manager
SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo "==> تحديث السيرفر وتثبيت الأدوات"
apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https build-essential python3 ufw

if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

echo "==> نسخ البرنامج"
id adsmgr >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin adsmgr
mkdir -p "$APP_DIR"
if [ "$SRC_DIR" != "$APP_DIR" ]; then
  cp -r "$SRC_DIR"/src "$SRC_DIR"/public "$SRC_DIR"/deploy "$SRC_DIR"/package.json "$SRC_DIR"/package-lock.json "$APP_DIR"/
fi
git -C "$SRC_DIR" log -1 --format='%h %s' > "$APP_DIR/VERSION" 2>/dev/null || true
cd "$APP_DIR"
npm ci --omit=dev

NEW_PASS=""
if [ ! -f .env ]; then
  NEW_PASS="$(openssl rand -base64 12 | tr -d '/+=' | cut -c1-12)"
  cat > .env <<ENV
ADMIN_PASSWORD=$NEW_PASS
SESSION_SECRET=$(openssl rand -hex 32)
PUBLIC_URL=https://$DOMAIN
PORT=3000
DATA_DIR=$APP_DIR/data
ENV
  chmod 600 .env
fi
mkdir -p data
chown -R adsmgr:adsmgr "$APP_DIR"

echo "==> تشغيل الخدمة"
cat > /etc/systemd/system/ads-manager.service <<UNIT
[Unit]
Description=Ads Manager
After=network.target

[Service]
User=adsmgr
WorkingDirectory=$APP_DIR
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now ads-manager
systemctl restart ads-manager

echo "==> التحديث الأوتوماتيك من GitHub (كل دقيقتين)"
if [ -d "$SRC_DIR/.git" ] && [ "$SRC_DIR" != "$APP_DIR" ]; then
  cat > /etc/systemd/system/ads-autoupdate.service <<UNIT
[Unit]
Description=Ads Manager auto-update from GitHub
After=network-online.target

[Service]
Type=oneshot
ExecStart=/bin/bash $SRC_DIR/deploy/update.sh
UNIT
  cat > /etc/systemd/system/ads-autoupdate.timer <<UNIT
[Unit]
Description=Check GitHub for Ads Manager updates every 2 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=2min

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now ads-autoupdate.timer
fi

echo "==> HTTPS (Caddy)"
case "$DOMAIN" in ads.*) OPS_DOMAIN="operation.${DOMAIN#ads.}" ;; *) OPS_DOMAIN="operation.$DOMAIN" ;; esac
cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
  encode gzip
  request_body {
    max_size 100MB
  }
  reverse_proxy 127.0.0.1:3000
}

# لوحة الأوبريشن (نفس البرنامج — الصفحة بتتحدد من الدومين)
$OPS_DOMAIN {
  encode gzip
  reverse_proxy 127.0.0.1:3000
}
CADDY
systemctl reload caddy || systemctl restart caddy

ufw allow OpenSSH >/dev/null; ufw allow 80 >/dev/null; ufw allow 443 >/dev/null; ufw --force enable >/dev/null

echo
echo "✅ خلاص! افتح: https://$DOMAIN"
echo "📦 لوحة الأوبريشن: https://$OPS_DOMAIN (محتاجة A record لـ operation على نفس الـ IP)"
if [ -n "$NEW_PASS" ]; then
  echo "🔑 كلمة السر: $NEW_PASS   (احفظها — موجودة كمان في $APP_DIR/.env)"
else
  echo "🔑 كلمة السر زي ما هي (موجودة في $APP_DIR/.env)"
fi
