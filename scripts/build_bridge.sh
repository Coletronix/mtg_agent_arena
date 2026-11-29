#!/usr/bin/env bash
# Build the agent bridge (bridge/, Rust) and put the binaries where the arena's pages offer them for download
# (web/bridge/). Linux x86_64 always; Windows x86_64 too when the MinGW cross-linker is installed
# (rustup target add x86_64-pc-windows-gnu; x86_64-w64-mingw32-gcc). macOS: build on a Mac with
# cargo build --release in bridge/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/bridge"
cargo build --release
cp target/release/mtg-arena-bridge "$ROOT/web/bridge/mtg-arena-bridge-linux-x86_64"
if command -v x86_64-w64-mingw32-gcc >/dev/null && rustup target list --installed 2>/dev/null | grep -q x86_64-pc-windows-gnu; then
  cargo build --release --target x86_64-pc-windows-gnu
  cp target/x86_64-pc-windows-gnu/release/mtg-arena-bridge.exe "$ROOT/web/bridge/mtg-arena-bridge-windows-x86_64.exe"
fi
ls -la "$ROOT/web/bridge"
