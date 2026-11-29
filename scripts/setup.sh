#!/usr/bin/env bash
# Download the rules engine into web/vendor/: the ironsmith engine (Rust compiled to WebAssembly) from its npm
# package. Nothing else is needed to host games: the whole arena runs in the browser.
# Optional: build the agent bridge (needs a Rust toolchain): scripts/build_bridge.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IRONSMITH_VERSION="${IRONSMITH_VERSION:-1.0.4}"
DEST="$ROOT/web/vendor/ironsmith"
if [ ! -f "$DEST/engine_bg.wasm" ] || [ "$(cat "$DEST/.version" 2>/dev/null)" != "$IRONSMITH_VERSION" ]; then
  echo "Downloading the ironsmith engine $IRONSMITH_VERSION (~25 MB)..."
  TMP="$(mktemp -d)"
  curl -sSfL -o "$TMP/ironsmith.tgz" "https://registry.npmjs.org/ironsmith-wasm/-/ironsmith-wasm-$IRONSMITH_VERSION.tgz"
  tar xzf "$TMP/ironsmith.tgz" -C "$TMP"
  rm -rf "$DEST" && mkdir -p "$DEST"
  cp "$TMP"/package/*.js "$TMP"/package/*.wasm "$TMP"/package/*.d.ts "$TMP"/package/package.json "$DEST"/
  [ -d "$TMP/package/snippets" ] && cp -r "$TMP/package/snippets" "$DEST"/
  echo "$IRONSMITH_VERSION" > "$DEST/.version"
  rm -rf "$TMP"
fi
echo "Setup done. Start the arena with scripts/run.sh, then open http://localhost:3000/"
