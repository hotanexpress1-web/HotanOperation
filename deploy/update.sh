#!/usr/bin/env bash
# تحديث أوتوماتيك: بيشتغل كل دقيقتين (systemd timer)، ولو فيه نسخة جديدة على GitHub بينزلها ويعيد التشغيل.
# لو النسخة الجديدة مشتغلتش، بيرجع للنسخة اللي قبلها لوحده.
set -uo pipefail
SRC_DIR=/opt/src-ads
APP_DIR=/opt/ads-manager
BRANCH=main
exec 9>/run/ads-autoupdate.lock
flock -n 9 || exit 0

# ───── دومين لوحة الأوبريشن: operation.<نفس الدومين> — بيتضاف لـ Caddy مرة واحدة لوحده ─────
ensure_ops_domain() {
  local url host ops
  url=$(grep -E '^PUBLIC_URL=' "$APP_DIR/.env" 2>/dev/null | head -1 | cut -d= -f2- | tr -d '"'"'"' ')
  host=${url#https://}; host=${host#http://}; host=${host%%/*}
  [ -n "$host" ] || return 0
  case "$host" in ads.*) ops="operation.${host#ads.}" ;; *) ops="operation.$host" ;; esac
  grep -q "^$ops {" /etc/caddy/Caddyfile 2>/dev/null && return 0
  cat >> /etc/caddy/Caddyfile <<CADDY

$ops {
  encode gzip
  reverse_proxy 127.0.0.1:3000
}
CADDY
  systemctl reload caddy || systemctl restart caddy
  echo "🌐 اتضاف $ops لـ Caddy"
}
ensure_ops_domain

cd "$SRC_DIR" || exit 1
git fetch -q origin "$BRANCH" || { echo "fetch failed"; exit 0; }
OLD=$(git rev-parse HEAD)
NEW=$(git rev-parse "origin/$BRANCH")
[ "$OLD" = "$NEW" ] && exit 0
BAD=$(git rev-parse -q --verify refs/ads/bad 2>/dev/null || true)
[ "$NEW" = "$BAD" ] && exit 0   # النسخة دي اتجربت وفشلت — مستنيين تصليح

# ───── رسايل التليجرام للتحديث (بدأ / مستني / خلص وكان عبارة عن إيه / فشل) ─────
# التعديلات بتتكتب في ملف مؤقت هنا (كـ root) لأن المستخدم adsmgr ميقدرش يقرا الريبو
COMMITS=$(mktemp /tmp/ads-update.XXXXXX)
trap 'rm -f "$COMMITS"' EXIT
{ git log --reverse --format='@@@ %s%n%b' "$OLD..$NEW" 2>/dev/null; echo '### FILES'; git diff --name-only "$OLD" "$NEW" 2>/dev/null; } > "$COMMITS"
chmod 644 "$COMMITS"
notify() {  # notify <start|waiting|done|failed> [سبب]
  local script="$APP_DIR/deploy/notify-update.js"
  [ -f "$script" ] || return 0
  (cd "$APP_DIR" && timeout 90 runuser -u adsmgr -- /usr/bin/node "$script" "$1" "$OLD" "$NEW" "$COMMITS" "${2:-}") || true
}
WAIT_MARK=/run/ads-update-waiting

deploy() {
  local rev=$1
  git -C "$SRC_DIR" reset -q --hard "$rev" || return 1
  local lock_changed=1
  cmp -s "$SRC_DIR/package-lock.json" "$APP_DIR/package-lock.json" && lock_changed=0
  rm -rf "$APP_DIR/src" "$APP_DIR/public" "$APP_DIR/deploy"
  cp -r "$SRC_DIR"/src "$SRC_DIR"/public "$SRC_DIR"/deploy "$SRC_DIR"/package.json "$SRC_DIR"/package-lock.json "$APP_DIR"/
  git -C "$SRC_DIR" log -1 --format='%h %s' > "$APP_DIR/VERSION"
  if [ "$lock_changed" = 1 ]; then (cd "$APP_DIR" && npm ci --omit=dev --no-audit --no-fund) || return 1; fi
  chown -R adsmgr:adsmgr "$APP_DIR"
  systemctl restart ads-manager
  # نستنى ونتأكد إن اللوحة بترد
  for i in $(seq 1 15); do
    sleep 2
    code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/overview || true)
    [ "$code" = "401" ] || [ "$code" = "200" ] && return 0
  done
  return 1
}

# لو فيه نشر أو توليد شغال دلوقتي، منعملش restart — نستنى الدورة الجاية (كل دقيقتين)
BUSY="$APP_DIR/data/busy"
if [ -f "$BUSY" ] && [ -n "$(find "$BUSY" -mmin -5 2>/dev/null)" ]; then
  echo "⏳ فيه شغل ماشي ($(tr '\n' ' ' < "$BUSY")) — التحديث مستني"
  # رسالة «مستني» مرة واحدة بس لكل نسخة (مش كل دقيقتين)
  if [ "$(cat "$WAIT_MARK" 2>/dev/null)" != "$NEW" ]; then
    echo "$NEW" > "$WAIT_MARK"
    notify waiting "فيه شغل ماشي دلوقتي ($(head -c 80 "$BUSY" | tr '\n' ' '))"
  fi
  exit 0
fi
rm -f "$WAIT_MARK"

echo "تحديث: ${OLD:0:7} -> ${NEW:0:7}"
notify start
if deploy "$NEW"; then
  echo "✅ اتحدث لـ $(cat $APP_DIR/VERSION)"
  notify done
else
  echo "❌ النسخة ${NEW:0:7} مشتغلتش — راجعين لـ ${OLD:0:7}"
  deploy "$OLD" && echo "↩️ رجعنا للنسخة القديمة" || echo "⚠️ الرجوع فشل كمان"
  notify failed
  # منحاولش ننزل نفس النسخة البايظة تاني لحد ما ييجي commit جديد
  git -C "$SRC_DIR" update-ref refs/ads/bad "$NEW"
fi
