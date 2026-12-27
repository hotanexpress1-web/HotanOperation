#!/usr/bin/env bash
# أدوات مهارة المونتاج (قص الخلفية + الإيقاع). بيشتغل كـ root من التركيب ومن التحديث الأوتوماتيك، ومبيعملش حاجة لو كله متركّب
set -euo pipefail
V=/opt/montage-venv; WANT="rembg[cpu]==2.0.98 librosa==1.0.1"
[ "$(cat "$V/.done" 2>/dev/null)" = "$WANT" ] && exit 0
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq; apt-get install -y -qq python3-venv >/dev/null
[ -x "$V/bin/python" ] || python3 -m venv "$V"
"$V/bin/pip" install -q --no-cache-dir "rembg[cpu]==2.0.98" "librosa==1.0.1"
# موديل القص بينزل مرة واحدة، والمستخدم montage بيقراه بس
mkdir -p "$V/models"
U2NET_HOME="$V/models" "$V/bin/python" -I -c "from rembg import new_session; new_session('isnet-general-use')"
chmod -R a+rX "$V"
"$V/bin/python" -I -c "import rembg, librosa, soundfile" # لو حاجة ناقصة ميتسجلش إنه خلص
echo "$WANT" > "$V/.done"
