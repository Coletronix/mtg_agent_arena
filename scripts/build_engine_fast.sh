#!/usr/bin/env bash
# Build the ironsmith engine from source, optimised for speed instead of size, into web/vendor/ironsmith-fast/.
# The npm package (scripts/setup.sh) is built with opt-level "z" (smallest); this is the same release with
# opt-level 3 and fat LTO. Then start the arena with: scripts/run.sh --fast-engine
#
# Needs: a Rust toolchain with the wasm32-unknown-unknown target (rustup target add wasm32-unknown-unknown), git,
# about 10 GB of disk and 8+ GB of RAM. The first build takes a while (around 15–30 minutes).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${IRONSMITH_VERSION:-1.0.4}"
WORK="${IRONSMITH_BUILD_DIR:-$ROOT/vendor/ironsmith-build}"
WBG_VERSION=0.2.120   # must match the wasm-bindgen crate in ironsmith's Cargo.lock
[ -f "$ROOT/web/vendor/ironsmith/ironsmith.js" ] || "$ROOT/scripts/setup.sh"
mkdir -p "$WORK"
if [ ! -d "$WORK/src/.git" ]; then
  git clone --depth 1 --branch "ironsmith-wasm-v$VERSION" https://github.com/Chiplis/ironsmith.git "$WORK/src"
fi
if ! "$WORK/wbg/bin/wasm-bindgen" --version 2>/dev/null | grep -q "$WBG_VERSION"; then
  cargo install wasm-bindgen-cli --version "$WBG_VERSION" --locked --root "$WORK/wbg"
fi
cd "$WORK/src"
CARGO_TARGET_DIR="$WORK/target" cargo build --locked --target wasm32-unknown-unknown \
  --config 'profile.wasm-speed.inherits="release"' --config 'profile.wasm-speed.opt-level=3' \
  --config 'profile.wasm-speed.lto="fat"' --config 'profile.wasm-speed.codegen-units=16' \
  --config 'profile.wasm-speed.package.ironsmith-card-source.opt-level=3' \
  --profile wasm-speed -p ironsmith-engine-wasm --no-default-features --features ironsmith-engine-wasm/wasm-lean
OUT="$ROOT/web/vendor/ironsmith-fast"
mkdir -p "$OUT"
# the npm package's facade and verifier, with this engine module
cp "$ROOT"/web/vendor/ironsmith/*.js "$ROOT"/web/vendor/ironsmith/*.d.ts "$ROOT"/web/vendor/ironsmith/verifier_bg.wasm "$OUT"/
"$WORK/wbg/bin/wasm-bindgen" "$WORK/target/wasm32-unknown-unknown/wasm-speed/ironsmith_engine_wasm.wasm" \
  --target web --out-dir "$OUT" --out-name engine
echo "Built the fast engine into $OUT. Start the arena with: scripts/run.sh --fast-engine"
