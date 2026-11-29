#!/usr/bin/env bash
# Stop the web server started with scripts/run.sh
pids=$(pgrep -f "http.server .*--directory .*/web" || true)
[ -n "$pids" ] && kill $pids && echo "stopped $pids" || echo "not running"
