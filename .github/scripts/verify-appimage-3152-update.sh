#!/usr/bin/env bash
set -euo pipefail

new_dir="$(realpath "$1")"
project_dir="$PWD"
temp="$(mktemp -d)"
active_pid=
http_pid=
cleanup() {
  if [[ -n "$active_pid" ]]; then
    kill -- "-$active_pid" 2>/dev/null || true
    wait "$active_pid" 2>/dev/null || true
  fi
  if [[ -n "$http_pid" ]]; then
    kill "$http_pid" 2>/dev/null || true
  fi
  rm -rf -- "$temp"
}
trap cleanup EXIT

cdp="$project_dir/.github/scripts/linux-release-cdp.cjs"
export XDG_CONFIG_HOME="$temp/config"
export XDG_CACHE_HOME="$temp/cache"
export APPIMAGE_EXTRACT_AND_RUN=1

new_image="$new_dir/Centrio-3.15.2.AppImage"
deb="$new_dir/messengerapp_3.15.2_amd64.deb"
new_image_digest="$(sha512sum "$new_image" | cut -d' ' -f1)"

mkdir -p "$temp/old"
old_image="$temp/old/Centrio.AppImage"
curl -fsS --retry 3 --max-time 180 \
  https://download.centrio.me/linux/Centrio-3.15.1.AppImage -o "$old_image"
old_digest='AjW4tB4/4LOhptOO+hpQJUtALYibCgHmkDIIz2p/m55ny+F8S+nEoMHGNaYaeDbGx1a2UiH+Z7XNiqLXu9rXfw=='
test "$(openssl dgst -sha512 -binary "$old_image" | openssl base64 -A)" = "$old_digest"
chmod +x "$old_image"
(cd "$temp/old" && "$old_image" --appimage-extract >/dev/null)

old_app="$temp/old/squashfs-root"
test -f "$old_app/resources/app-update.yml"
# Only the extracted test copy points at the private feed. The signed-off
# AppImage bytes on disk remain intact until the native updater replaces them.
sed -i 's|^url:.*$|url: http://127.0.0.1:18765/|' "$old_app/resources/app-update.yml"
grep -Fx 'url: http://127.0.0.1:18765/' "$old_app/resources/app-update.yml"

python3 -m http.server 18765 --bind 127.0.0.1 --directory "$new_dir" >"$temp/feed.log" 2>&1 &
http_pid=$!
for ((i = 0; i < 10; i++)); do
  if curl --noproxy '*' -fsS http://127.0.0.1:18765/latest-linux.yml >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
curl --noproxy '*' -fsS http://127.0.0.1:18765/latest-linux.yml >/dev/null

APPIMAGE="$old_image" setsid "$old_app/AppRun" --no-sandbox --disable-gpu \
  --remote-debugging-port=18764 >"$temp/old.log" 2>&1 &
active_pid=$!
if ! node "$cdp" 18764 api 3.15.1; then
  tail -n 50 "$temp/old.log" >&2
  exit 1
fi
node "$cdp" 18764 profile

for ((i = 0; i < 120; i++)); do
  if grep -Fq 'Event: update-downloaded' "$temp/old.log"; then
    break
  fi
  sleep 1
done
if ! grep -Fq 'Event: update-downloaded' "$temp/old.log"; then
  tail -n 60 "$temp/old.log" >&2
  cat "$temp/feed.log" >&2
  exit 1
fi
cached_image="$(find "$XDG_CACHE_HOME" -type f -name '*.AppImage' -print -quit)"
test -n "$cached_image"
test "$(sha512sum "$cached_image" | cut -d' ' -f1)" = "$new_image_digest"
printf '%s\n' 'The packaged 3.15.1 updater downloaded and verified the exact 3.15.2 AppImage.'

node "$cdp" 18764 install
for ((i = 0; i < 90; i++)); do
  if grep -rFq 'app version = 3.15.2' "$XDG_CONFIG_HOME"/*/logs 2>/dev/null; then
    break
  fi
  sleep 1
done
if ! grep -rFq 'app version = 3.15.2' "$XDG_CONFIG_HOME"/*/logs 2>/dev/null; then
  tail -n 55 "$temp/old.log" >&2
  printf '%s\n' 'The native installer did not relaunch the upgraded application.' >&2
  exit 1
fi
test "$(sha512sum "$old_image" | cut -d' ' -f1)" = "$new_image_digest"
settings_file="$(find "$XDG_CONFIG_HOME" -maxdepth 2 -name config.json -print -quit)"
node -e 'if (require(process.argv[1]).sidebarBarExpanded !== true) process.exitCode = 1' "$settings_file"
printf '%s\n' 'The native updater replaced the AppImage, relaunched 3.15.2 and kept the 3.15.1 profile.'

export XDG_CONFIG_HOME="$temp/appimage-config"
export XDG_CACHE_HOME="$temp/appimage-cache"
setsid "$old_image" --no-sandbox --disable-gpu --remote-debugging-port=18766 >"$temp/updated.log" 2>&1 &
active_pid=$!
if ! node "$cdp" 18766 ready 3.15.2; then
  tail -n 50 "$temp/updated.log" >&2
  exit 1
fi
kill -- "-$active_pid" 2>/dev/null || true
wait "$active_pid" 2>/dev/null || true
active_pid=
export XDG_CONFIG_HOME="$temp/deb-config"
export XDG_CACHE_HOME="$temp/deb-cache"
dpkg-deb -x "$deb" "$temp/deb"
binary="$(find "$temp/deb/opt" -type f -name messengerapp -perm -111 -print -quit)"
test -n "$binary"
resources="$(dirname "$binary")/resources"
test "$(cat "$resources/package-type")" = deb
"$resources/engines/singbox/sing-box" version
"$resources/engines/xray/xray" version
cat /etc/os-release
for executable in "$binary" "$resources/engines/singbox/sing-box" "$resources/engines/xray/xray"; do
  requirement="$(readelf --version-info "$executable" |
    grep -oE 'Name: GLIBC_[0-9]+([.][0-9]+)+' | sort -V | tail -n 1 || true)"
  printf '%s highest required glibc symbol: %s\n' "$(basename "$executable")" "${requirement#Name: }"
done
setsid "$binary" --no-sandbox --disable-gpu --remote-debugging-port=18763 >"$temp/deb.log" 2>&1 &
active_pid=$!
if ! node "$cdp" 18763 ready 3.15.2; then
  tail -n 50 "$temp/deb.log" >&2
  exit 1
fi

sudo apt-get install -y --no-install-recommends "$deb"
test "$(dpkg-query -W -f='${Version}' messengerapp)" = 3.15.2
printf '%s\n' 'The .deb installed successfully through the system package manager.'
