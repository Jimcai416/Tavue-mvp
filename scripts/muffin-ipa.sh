#!/bin/bash
# Build a signed, internal TestFlight IPA locally. No EAS login and no upload.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(uname -s)" != Darwin ]]; then echo "Use a Mac with Xcode, Node, CocoaPods and Apple signing access." >&2; exit 1; fi
for tool in node npm xcodebuild pod git; do command -v "$tool" >/dev/null || { echo "Missing $tool"; exit 1; }; done
# /usr/bin/xcodebuild is also present on machines with only Command Line Tools.
# Select the full IDE for this process and its children, without a global switch.
developer="${DEVELOPER_DIR:-$(xcode-select -p 2>/dev/null || true)}"
if [[ ! -x "$developer/usr/bin/xcodebuild" && ! -x "$developer/Contents/Developer/usr/bin/xcodebuild" ]]; then
  developer=""
  for candidate in /Applications/Xcode.app /Applications/Xcode*.app "$HOME"/Applications/Xcode*.app; do
    if [[ -x "$candidate/Contents/Developer/usr/bin/xcodebuild" ]]; then
      developer="$candidate/Contents/Developer"
      break
    fi
  done
  if [[ -z "$developer" ]]; then
    echo "Full Xcode is required. Install and open Xcode, or set DEVELOPER_DIR to the installed Xcode.app/Contents/Developer." >&2
    exit 1
  fi
fi
export DEVELOPER_DIR="$developer"
echo "Using $DEVELOPER_DIR"
if ! xcodebuild -version || ! xcodebuild -checkFirstLaunchStatus || ! xcrun --sdk iphoneos --show-sdk-version; then
  echo "Open the selected Xcode, complete first launch and install iOS support, then retry." >&2
  exit 1
fi
build="${1:-}"
if ! [[ "$build" =~ ^[1-9][0-9]*$ ]]; then echo "Usage: bash scripts/muffin-ipa.sh <unused Apple build number>"; exit 1; fi
if [[ -z "${EXPO_PUBLIC_TAVUE_SUPABASE_PUBLISHABLE_KEY:-}" ]]; then
  read -r -s -p "Tavue production Supabase publishable key (sb_publishable_ only): " EXPO_PUBLIC_TAVUE_SUPABASE_PUBLISHABLE_KEY
  echo
fi
[[ "$EXPO_PUBLIC_TAVUE_SUPABASE_PUBLISHABLE_KEY" =~ ^sb_publishable_[a-zA-Z0-9_-]{24,}$ ]] || { echo "A real client publishable key is required."; exit 1; }
export EXPO_PUBLIC_TAVUE_SUPABASE_PUBLISHABLE_KEY
export EXPO_PUBLIC_TAVUE_SUPABASE_URL="https://rmklwaxofmdtwdxbfcht.supabase.co"
export EXPO_PUBLIC_TAVUE_PRODUCTION_SUPABASE_URL="$EXPO_PUBLIC_TAVUE_SUPABASE_URL"
export CI=1 EXPO_NO_DOTENV=1
# Use a fresh checkout so the user's Xcode project and working tree stay intact.
out="$(mktemp -d "$HOME/Tavue-2.0-$build.XXXXXX")"
echo "Build directory: $out"
mkdir "$out/source"
git archive HEAD | tar -x -C "$out/source"
cd "$out/source"
while IFS='=' read -r key value; do export "$key=$value"; done < <(node -e 'for (const [k,v] of Object.entries(require("./eas.json").build["muffin-20"].env)) console.log(k+"="+v)')
[[ "$TAVUE_INTERNAL_VERSION" = 2.0.1 && "$EXPO_PUBLIC_APP_ENV" = production-accounts ]]
node -e 'const a=require("./app.json");a.expo.ios.buildNumber=process.argv[1];require("fs").writeFileSync("app.json",JSON.stringify(a,null,2))' "$build"
npm ci
node_modules/.bin/expo prebuild -p ios --no-install
(cd ios && pod install)
if [[ -z "${SENTRY_AUTH_TOKEN:-}" ]]; then export SENTRY_DISABLE_AUTO_UPLOAD=true; fi
xcodebuild -workspace ios/Tavue.xcworkspace -scheme Tavue -configuration Release -destination 'generic/platform=iOS' -allowProvisioningUpdates -archivePath "$out/Tavue.xcarchive" archive
app="$out/Tavue.xcarchive/Products/Applications/Tavue.app"
for plist in "$app/Info.plist" "$app"/AppClips/*.app/Info.plist "$app"/PlugIns/*.appex/Info.plist; do
  [[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist")" = 2.0.1 ]]
  [[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$plist")" = "$build" ]]
done
cat >"$out/ExportOptions.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>destination</key><string>export</string>
<key>teamID</key><string>JPHT9663X6</string>
<key>signingStyle</key><string>automatic</string>
<key>manageAppVersionAndBuildNumber</key><false/>
<key>testFlightInternalTestingOnly</key><true/>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$out/Tavue.xcarchive" -exportOptionsPlist "$out/ExportOptions.plist" -exportPath "$out/export" -allowProvisioningUpdates
ls -lh "$out"/export/*.ipa
open "$out/export"
