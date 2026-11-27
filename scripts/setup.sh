#!/usr/bin/env bash
# Download the dependencies into vendor/: a Java 21 JDK (Eclipse Temurin) and the Forge MTG engine release.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FORGE_VERSION="${FORGE_VERSION:-2.0.16}"
mkdir -p "$ROOT/vendor" "$ROOT/data/forge-user" "$ROOT/data/forge-cache"
cd "$ROOT/vendor"
if [ ! -x jdk/bin/java ]; then
  echo "Downloading JDK 21..."
  curl -sL -o jdk.tar.gz "https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse"
  tar xzf jdk.tar.gz && rm jdk.tar.gz && mv jdk-21* jdk
fi
if ! ls forge/forge-gui-desktop-*-jar-with-dependencies.jar >/dev/null 2>&1; then
  echo "Downloading Forge $FORGE_VERSION (~300 MB)..."
  curl -sL -o forge.tar.bz2 "https://github.com/Card-Forge/forge/releases/download/forge-$FORGE_VERSION/forge-installer-$FORGE_VERSION.tar.bz2"
  mkdir -p forge && tar xjf forge.tar.bz2 -C forge && rm forge.tar.bz2
fi
# keep Forge's preferences and caches inside this project
printf "userDir=%s\ncacheDir=%s\n" "$ROOT/data/forge-user" "$ROOT/data/forge-cache" > forge/forge.profile.properties
"$ROOT/scripts/build.sh"
echo "Setup done. Start the server with scripts/run.sh"
