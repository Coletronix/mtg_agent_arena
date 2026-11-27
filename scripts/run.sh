#!/usr/bin/env bash
# Start the mtgai server. Usage: scripts/run.sh [--port 8080] [--host 0.0.0.0]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
JAVA_HOME="${JAVA_HOME:-$ROOT/vendor/jdk}"
FORGE_DIR="$ROOT/vendor/forge"
FORGE_JAR="$(ls "$FORGE_DIR"/forge-gui-desktop-*-jar-with-dependencies.jar | head -1)"
[ -d "$ROOT/server/build/classes" ] || "$ROOT/scripts/build.sh"
cd "$FORGE_DIR"
exec "$JAVA_HOME/bin/java" -Xmx4g -Djava.awt.headless=true -Dio.netty.tryReflectionSetAccessible=true \
  -Dfile.encoding=UTF-8 -Dmtgai.root="$ROOT" -Dmtgai.forge="$FORGE_DIR" \
  --add-opens java.base/java.lang=ALL-UNNAMED --add-opens java.base/java.util=ALL-UNNAMED \
  -cp "$ROOT/server/build/classes:$FORGE_JAR" mtgai.Main "$@"
