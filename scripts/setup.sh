#!/usr/bin/env bash
# One-time setup on macOS. Safe to re-run: skips anything already installed.
# Installs: Java (Homebrew openjdk), OpenMTP, Python packages (.venv), Connect IQ SDK, SDK Manager,
# and the Labor Figma bridge/plugin (.labor/). Prints the steps only a human can do.
set -euo pipefail
cd "$(dirname "$0")/.."

CIQ_HOME="$HOME/Library/Application Support/Garmin/ConnectIQ"
DEVICE="$(node -p 'require("./watchface.config.json").device')"
todo=()
say() { printf '\n== %s\n' "$*"; }

say "Basics"
[[ "$(uname)" == Darwin ]] || { echo "This script is for macOS. On Windows/Linux follow README.md by hand."; exit 1; }
command -v brew >/dev/null || { echo "Homebrew is required: https://brew.sh"; exit 1; }
node -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)' || { echo "Node 20+ is required (brew install node)"; exit 1; }
command -v python3 >/dev/null || brew install python
echo "✓ brew, node $(node -v), $(python3 --version)"

say "Java (for Garmin's compiler)"
if /usr/bin/java -version >/dev/null 2>&1 || [[ -x /opt/homebrew/opt/openjdk/bin/java || -x /usr/local/opt/openjdk/bin/java ]]; then echo "✓ java"
else brew install openjdk; fi

say "OpenMTP (copies the face onto the watch)"
if [[ -d /Applications/OpenMTP.app ]]; then echo "✓ OpenMTP"; else brew install --cask openmtp; fi

say "Python packages (.venv: Pillow, fontTools)"
if [[ ! -x .venv/bin/python ]]; then
  python3 -m venv .venv
  xattr -w com.dropbox.ignored 1 .venv 2>/dev/null || true
fi
.venv/bin/python -m pip install -q --disable-pip-version-check pillow fonttools numpy && echo "✓ .venv"

say "Connect IQ SDK"
if ls -d "$CIQ_HOME"/Sdks/*/bin/monkeyc >/dev/null 2>&1; then
  echo "✓ $(ls -d "$CIQ_HOME"/Sdks/*/ | sort | tail -1)"
else
  FILE=$(curl -sf https://developer.garmin.com/downloads/connect-iq/sdks/sdks.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).at(-1).mac))')
  echo "downloading $FILE (~250 MB)"
  TMP=$(mktemp -d); curl -sfL -o "$TMP/sdk.dmg" "https://developer.garmin.com/downloads/connect-iq/sdks/$FILE"
  MNT=$(hdiutil attach -nobrowse -readonly "$TMP/sdk.dmg" | tail -1 | awk -F'\t' '{print $NF}')
  NAME=$(ls "$MNT" | head -1)
  mkdir -p "$CIQ_HOME/Sdks"; ditto "$MNT/$NAME" "$CIQ_HOME/Sdks/$NAME"
  hdiutil detach -quiet "$MNT"; rm -rf "$TMP"
  printf '%s' "$CIQ_HOME/Sdks/$NAME" > "$CIQ_HOME/current-sdk.cfg"
  echo "✓ installed $NAME"
fi

say "SDK Manager (needed once, to download the watch's device files)"
MGR=""
for p in /Applications/SdkManager.app "$HOME/Applications/SdkManager.app"; do [[ -d "$p" ]] && MGR="$p"; done
if [[ -z "$MGR" ]]; then
  TMP=$(mktemp -d); curl -sfL -o "$TMP/mgr.dmg" https://developer.garmin.com/downloads/connect-iq/sdk-manager/connectiq-sdk-manager.dmg
  MNT=$(hdiutil attach -nobrowse -readonly "$TMP/mgr.dmg" | tail -1 | awk -F'\t' '{print $NF}')
  mkdir -p "$HOME/Applications"; ditto "$MNT/SdkManager.app" "$HOME/Applications/SdkManager.app"
  hdiutil detach -quiet "$MNT"; rm -rf "$TMP"; MGR="$HOME/Applications/SdkManager.app"
fi
echo "✓ $MGR"
if [[ -d "$CIQ_HOME/Devices/$DEVICE" ]]; then echo "✓ device files for $DEVICE"
else todo+=("Open SdkManager ($MGR), sign in with your Garmin account, go to Devices and download your watch ($DEVICE). It may download every device; quit once yours is in."); fi

say "Labor (connects Figma to the scripts)"
if [[ ! -f .labor/extensions/bridge.js ]]; then
  rm -rf .labor; git clone -q --depth 1 https://github.com/brianokarski/pi-figma-labor.git .labor
fi
echo "✓ .labor (bridge + Figma plugin)"
todo+=("In Figma desktop: Plugins → Development → Import plugin from manifest… → pick $(pwd)/.labor/figma-plugin/manifest.json (once).")
todo+=("In Figma: import design/Vertigo Facemaker.fig (or open your own file), then run Plugins → Development → Labor and keep it open.")

say "Check"
bash scripts/ciq.sh doctor || true

if (( ${#todo[@]} )); then
  say "Your turn (needs a human)"
  i=1; for t in "${todo[@]}"; do echo "$i. $t"; i=$((i+1)); done
fi
echo; echo "Then: npm run bridge (in its own terminal, unless Claude Code/pi with figma-labor is running) → npm run sync → npm run build"
