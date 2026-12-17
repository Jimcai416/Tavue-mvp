#!/usr/bin/env bash
set -euo pipefail
origin="https://tavuelabs.com"
expected=$(jq -er .sha256 latest.json)
code=$(jq -er .versionCode latest.json)
[[ "$expected" =~ ^[a-f0-9]{64}$ && "$code" =~ ^[0-9]+$ ]]
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl --proto '=https' -fsS --max-time 30 "$origin/android" | grep -q 'id="download"'
curl --proto '=https' -fsS --max-time 30 "$origin/android/latest.json" -o "$tmp/latest.json"
jq -e --arg sha "$expected" --argjson code "$code" '.versionCode==$code and .sha256==$sha' "$tmp/latest.json"
curl --proto '=https' -fsS --retry 1 --max-time 240 -D "$tmp/headers" "$origin/Tavue.apk?v=$code" -o "$tmp/Tavue.apk"
grep -qi '^content-type: application/vnd.android.package-archive' "$tmp/headers"
echo "$expected  $tmp/Tavue.apk" | sha256sum --check
echo "Official site serves verified Android build $code"
