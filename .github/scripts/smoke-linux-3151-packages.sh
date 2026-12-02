#!/usr/bin/env bash
set -euo pipefail

temp="$(mktemp -d)"
active_pid=
cleanup() {
  if [[ -n "$active_pid" ]]; then
    kill -- "-$active_pid" 2>/dev/null || true
    wait "$active_pid" 2>/dev/null || true
  fi
  rm -rf -- "$temp"
}
trap cleanup EXIT

smoke() {
  local name=$1 port=$2
  shift 2
  local output="$temp/$name.log"
  XDG_CONFIG_HOME="$temp/$name-config" setsid "$@" --no-sandbox --disable-gpu \
    --remote-debugging-port="$port" >"$output" 2>&1 &
  active_pid=$!
  for ((attempt = 0; attempt < 60; attempt++)); do
    if curl --noproxy '*' -fsS --max-time 1 "http://127.0.0.1:$port/json/list" 2>/dev/null |
      grep -Eq '"url"[[:space:]]*:[[:space:]]*"file://[^"]*/index\.html'; then
      printf '%s rendered the Centrio main window\n' "$name"
      kill -- "-$active_pid" 2>/dev/null || true
      wait "$active_pid" 2>/dev/null || true
      active_pid=
      return
    fi
    if ! kill -0 "$active_pid" 2>/dev/null; then
      break
    fi
    sleep 1
  done
  tail -n 40 "$output" >&2
  printf '%s never opened the Centrio main window\n' "$name" >&2
  return 1
}

appimage="$PWD/dist/Centrio-3.15.1.AppImage"
chmod +x "$appimage"
smoke AppImage 18761 env APPIMAGE_EXTRACT_AND_RUN=1 "$appimage"

deb=dist/messengerapp_3.15.1_amd64.deb
test "$(dpkg-deb -f "$deb" Version)" = 3.15.1
test "$(dpkg-deb -f "$deb" Architecture)" = amd64
dpkg-deb -x "$deb" "$temp/deb"
binary="$(find "$temp/deb/opt" -type f -name messengerapp -perm -111 -print -quit)"
test -n "$binary"
test "$(cat "$(dirname "$binary")/resources/package-type")" = deb
smoke Debian 18762 "$binary"
