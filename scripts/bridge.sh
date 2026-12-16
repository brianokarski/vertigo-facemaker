#!/usr/bin/env bash
# Runs the Labor bridge (127.0.0.1:3846) that lets `npm run sync` read Figma.
# Not needed if Claude Code or pi with the figma-labor plugin is running (they start it).
# Runs in the foreground: keep this terminal open, or start it in the background (`npm run bridge &`).
set -euo pipefail
cd "$(dirname "$0")/.."

if curl -sf http://127.0.0.1:3846/status >/dev/null 2>&1; then
  echo "bridge already running:"; curl -s http://127.0.0.1:3846/status; echo
  exit 0
fi
if [[ ! -f .labor/extensions/bridge.js ]]; then
  rm -rf .labor; git clone -q --depth 1 https://github.com/brianokarski/pi-figma-labor.git .labor
fi
echo "Figma plugin (import once): $(pwd)/.labor/figma-plugin/manifest.json"
echo "In Figma run Plugins → Development → Labor, then check with: npm run figma"
exec node .labor/extensions/bridge.js
