#!/usr/bin/env bash
# Compile the mtgai server against the Forge jar.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
JAVA_HOME="${JAVA_HOME:-$ROOT/vendor/jdk}"
FORGE_JAR="$(ls "$ROOT"/vendor/forge/forge-gui-desktop-*-jar-with-dependencies.jar | head -1)"
OUT="$ROOT/server/build"
rm -rf "$OUT" && mkdir -p "$OUT/classes"
find "$ROOT/server/src" -name '*.java' > "$OUT/sources.txt"
"$JAVA_HOME/bin/javac" -nowarn -encoding UTF-8 --release 17 -cp "$FORGE_JAR" -d "$OUT/classes" @"$OUT/sources.txt"
echo "Built into $OUT/classes"
