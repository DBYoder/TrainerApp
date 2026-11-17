#!/usr/bin/env bash
# Build the Windows test package zip. Run from the repo root on Linux or macOS:
#   tools/make-test-package.sh
# Needs: node/npm (with app dependencies installed), git, zip. Output: release/cadence-test-package.zip
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/release"
PKG="$OUT/cadence-test-package"
rm -rf "$PKG" "$OUT/cadence-test-package.zip"
mkdir -p "$PKG"/{app,device,data,results,source}

echo "== build the app"
( cd "$ROOT/app" && npm run build && npm run build:electron && rm -rf release && \
  npx electron-builder --win dir -c.extraResources= -c.win.signAndEditExecutable=false )
cp -r "$ROOT/app/release/win-unpacked/." "$PKG/app/"

echo "== device service and test scripts"
( cd "$ROOT/device" && cp -r cadence_device ridecontroller spike.py selfcheck.py requirements.txt README.md "$PKG/device/" )
find "$PKG/device" -name __pycache__ -type d -prune -exec rm -rf {} +

echo "== launchers and docs"
cp "$ROOT/tools/test-package/"*.bat "$ROOT/tools/test-package/README-FIRST.txt" "$ROOT/tools/test-package/TEST-CHECKLIST.md" "$PKG/"
cp "$ROOT/tools/test-package/results-README.txt" "$PKG/results/README.txt"
echo "Created on first run: your riders, rides and logs (cadence.log)." > "$PKG/data/README.txt"

echo "== source"
( cd "$ROOT" && git archive --format=zip -o "$PKG/source/cadence-source.zip" HEAD )

echo "== zip"
( cd "$OUT" && zip -qr cadence-test-package.zip cadence-test-package )
ls -lh "$OUT/cadence-test-package.zip"
