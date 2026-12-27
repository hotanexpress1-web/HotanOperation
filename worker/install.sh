#!/usr/bin/env bash
# تركيب سيرفر المونتاج على Ubuntu 24.04 (سيرفر لوحده، مش سيرفر اللوحة)
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "شغّل الأمر بـ root"; exit 1; }
[ -d /opt/ads-manager ] && { echo "ده سيرفر اللوحة — المونتاج بيتركّب على السيرفر الجديد بس"; exit 1; }
REPO=https://github.com/hotanexpress1-web/HotanOperation.git
SRC=/opt/montage-src; ENVF=/etc/montage.env; DATA=/var/lib/montage

echo "==> البرامج"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq; apt-get install -y -qq ffmpeg nodejs git curl ca-certificates ufw >/dev/null
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ] || { echo "محتاج Ubuntu 24.04 (Node 18 أو أحدث)"; exit 1; }
id montage >/dev/null 2>&1 || useradd --system --create-home --home-dir /home/montage --shell /bin/bash montage
install -d -o montage -g montage -m 700 "$DATA"
if [ -d "$SRC/.git" ]; then git -C "$SRC" fetch -q origin main && git -C "$SRC" reset -q --hard origin/main; else git clone -q --depth 1 "$REPO" "$SRC"; fi

echo "==> أدوات المونتاج (قص الخلفية والإيقاع) — كام دقيقة"
bash "$SRC/worker/setup.sh" || echo "⚠️ أدوات القص متركّبتش — المونتاج هيشتغل من غيرها"

echo "==> Claude Code"
[ -x /home/montage/.local/bin/claude ] || runuser -l montage -c 'curl -fsSL https://claude.ai/install.sh | bash'

if [ ! -s "$ENVF" ]; then
  read -rp "لينك اللوحة (مثلًا https://ads.example.com): " U </dev/tty
  read -rsp "مفتاح سيرفر المونتاج (من بنك المنتجات ← 🤖 مونتاج كلود): " K </dev/tty; echo
  case "$U" in https://*) ;; *) echo "اللينك لازم يبدأ بـ https://"; exit 1 ;; esac
  [[ "$K" =~ ^hm_[0-9a-f]{48}$ ]] || { echo "المفتاح مش مظبوط — انسخه تاني"; exit 1; }
  U=${U%/}
  code=$(printf 'header = "Authorization: Bearer %s"\n' "$K" | curl -s -o /dev/null -w '%{http_code}' -K - "$U/worker/ping" || true)
  [ "$code" = 200 ] || { echo "اللوحة مقبلتش المفتاح (رد $code) — راجع اللينك والمفتاح"; exit 1; }
  (umask 077; printf 'PANEL_URL=%s\nPANEL_TOKEN=%s\n' "$U" "$K" > "$ENVF")
  echo "✅ اللوحة وصلت"
fi

cat > /etc/systemd/system/montage.service <<UNIT
[Unit]
Description=Hotan montage worker
After=network-online.target
Wants=network-online.target
[Service]
User=montage
EnvironmentFile=$ENVF
Environment=HOME=/home/montage PATH=/home/montage/.local/bin:/usr/local/bin:/usr/bin:/bin MONTAGE_DIR=$DATA
ExecStart=/usr/bin/node $SRC/worker/worker.js
Restart=always
RestartSec=15
Nice=5
NoNewPrivileges=yes
ProtectSystem=full
[Install]
WantedBy=multi-user.target
UNIT
# تحديث أوتوماتيك من GitHub كل 10 دقايق، ومش في نص مونتاج
cat > /usr/local/sbin/montage-update <<'UPD'
#!/usr/bin/env bash
set -euo pipefail
[ -e /var/lib/montage/busy ] && exit 0
cd /opt/montage-src; git fetch -q origin main
git diff --quiet HEAD origin/main -- worker && exit 0
git reset -q --hard origin/main
bash worker/setup.sh || true
systemctl restart montage
UPD
cat > /usr/local/bin/montage <<'CMD'
#!/usr/bin/env bash
case "${1:-}" in
  login) runuser -l montage -c '~/.local/bin/claude auth login' && systemctl restart montage ;;
  status) systemctl --no-pager status montage | head -5; runuser -l montage -c '~/.local/bin/claude auth status --text' || true ;;
  logs) journalctl -u montage -n 50 -f ;;
  relink) rm -f /etc/montage.env; bash /opt/montage-src/worker/install.sh ;;
  *) echo "montage login | status | logs | relink" ;;
esac
CMD
chmod 755 /usr/local/sbin/montage-update /usr/local/bin/montage
printf '[Service]\nType=oneshot\nExecStart=/usr/local/sbin/montage-update\n' > /etc/systemd/system/montage-update.service
printf '[Timer]\nOnBootSec=5min\nOnUnitActiveSec=10min\n[Install]\nWantedBy=timers.target\n' > /etc/systemd/system/montage-update.timer
ufw allow OpenSSH >/dev/null; ufw --force enable >/dev/null
systemctl daemon-reload; systemctl enable -q --now montage-update.timer

if ! runuser -l montage -c '~/.local/bin/claude auth status' >/dev/null 2>&1; then
  echo; echo "==> سجّل دخول بحساب كلود: افتح اللينك اللي هيظهر، وافق، والصق الكود هنا"
  runuser -l montage -c '~/.local/bin/claude auth login' </dev/tty
fi
systemctl enable -q montage; systemctl restart montage
echo; echo "✅ سيرفر المونتاج شغال. الحالة: montage status · السجل: montage logs"
