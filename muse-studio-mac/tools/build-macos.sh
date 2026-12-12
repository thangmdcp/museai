#!/bin/zsh
set -euo pipefail
TASK_ROOT="${0:A:h:h}"
cd "$TASK_ROOT"
if [[ "$(uname -m)" != "arm64" ]]; then
  print -u2 "This build targets Apple Silicon (arm64)."
  exit 1
fi
TASK_PROFILE=release
TASK_FLAGS=(--release)
if [[ "${1:-}" == "--debug" ]]; then TASK_PROFILE=debug; TASK_FLAGS=(); fi
print "Building Next.js UI..."
(cd "$TASK_ROOT/ui" && npm run build)
cargo build --locked "${TASK_FLAGS[@]}"
xcrun swiftc -module-cache-path "$TASK_ROOT/target/swift-module-cache" -O -target arm64-apple-macosx13.0 "$TASK_ROOT/resources/quality/FaceQuality.swift" -o "$TASK_ROOT/target/FaceQuality"
TASK_APP="${MUSE_APP_OUTPUT:-$TASK_ROOT/dist/Muse Studio Mac.app}"
mkdir -p "$TASK_APP/Contents/MacOS" "$TASK_APP/Contents/Resources"
cp "$TASK_ROOT/target/$TASK_PROFILE/muse-studio-mac" "$TASK_APP/Contents/MacOS/muse-studio-mac"
chmod 755 "$TASK_APP/Contents/MacOS/muse-studio-mac"
cp "$TASK_ROOT/target/FaceQuality" "$TASK_APP/Contents/Resources/FaceQuality"
codesign --force --sign - "$TASK_APP/Contents/Resources/FaceQuality"
python3 - "$TASK_APP" <<'PY'
import plistlib,sys
from pathlib import Path
app=Path(sys.argv[1])
data={
  'CFBundleIdentifier':'local.muse.studio.mac',
  'CFBundleName':'Muse Studio Mac','CFBundleDisplayName':'Muse Studio Mac',
  'CFBundleExecutable':'muse-studio-mac','CFBundlePackageType':'APPL',
  'CFBundleShortVersionString':'1.2.0','CFBundleVersion':'1.2.17',
  'CFBundleIconFile':'AppIcon.icns','LSMinimumSystemVersion':'13.0',
  'NSHighResolutionCapable':True,
  'NSAppTransportSecurity':{
    'NSAllowsLocalNetworking':True,
    'NSExceptionDomains':{'127.0.0.1':{'NSExceptionAllowsInsecureHTTPLoads':True}},
  },
}
(app/'Contents/Info.plist').write_bytes(plistlib.dumps(data))
PY
TASK_ICONSET="$TASK_ROOT/target/AppIcon.iconset"
TASK_ICON="$TASK_ROOT/icons/macos.png"
mkdir -p "$TASK_ICONSET"
for TASK_SIZE in 16 32 128 256 512; do
  sips -s format png -z "$TASK_SIZE" "$TASK_SIZE" "$TASK_ICON" --out "$TASK_ICONSET/icon_${TASK_SIZE}x${TASK_SIZE}.png" >/dev/null
  TASK_DOUBLE=$((TASK_SIZE * 2))
  sips -s format png -z "$TASK_DOUBLE" "$TASK_DOUBLE" "$TASK_ICON" --out "$TASK_ICONSET/icon_${TASK_SIZE}x${TASK_SIZE}@2x.png" >/dev/null
done
iconutil -c icns "$TASK_ICONSET" -o "$TASK_APP/Contents/Resources/AppIcon.icns"
codesign --force --sign - "$TASK_APP"
codesign --verify --deep --strict "$TASK_APP"
print "Built: $TASK_APP"
