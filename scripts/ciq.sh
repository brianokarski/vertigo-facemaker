#!/usr/bin/env bash
# Connect IQ helpers.  Usage: scripts/ciq.sh build | sim | doctor
set -euo pipefail
cd "$(dirname "$0")/.."

DEVICE="$(node -p 'require("./watchface.config.json").device')"
OUT="bin/vertigowatchface.prg"
CIQ_HOME="$HOME/Library/Application Support/Garmin/ConnectIQ"
# Homebrew's openjdk is keg-only; use it if there's no system Java.
if ! /usr/bin/java -version >/dev/null 2>&1 && [[ -x /opt/homebrew/opt/openjdk/bin/java ]]; then
  export JAVA_HOME=/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home
  export PATH="/opt/homebrew/opt/openjdk/bin:$PATH"
fi

sdk_dir() {
  if [[ -n "${CIQ_SDK:-}" ]]; then echo "$CIQ_SDK"; return; fi
  if [[ -f "$CIQ_HOME/current-sdk.cfg" ]]; then sed 's:/*$::' "$CIQ_HOME/current-sdk.cfg"; return; fi
  ls -d "$CIQ_HOME"/Sdks/*/ 2>/dev/null | sort | tail -1 | sed 's:/*$::'
}

doctor() {
  local ok=1
  if java -version >/dev/null 2>&1; then echo "✓ java"; else echo "✗ java missing        -> brew install openjdk"; ok=0; fi
  local sdk; sdk="$(sdk_dir || true)"
  if [[ -n "$sdk" && -x "$sdk/bin/monkeyc" ]]; then echo "✓ Connect IQ SDK      $sdk"; else echo "✗ Connect IQ SDK      -> install SDK Manager: https://developer.garmin.com/connect-iq/sdk/ and download the latest SDK"; ok=0; fi
  if [[ -d "$CIQ_HOME/Devices/$DEVICE" ]]; then echo "✓ device $DEVICE"; else echo "✗ device $DEVICE     -> SDK Manager > Devices > download Forerunner 965"; ok=0; fi
  if [[ -f developer_key ]]; then echo "✓ developer_key"; else echo "· developer_key       (made automatically on first build)"; fi
  [[ $ok == 1 ]]
}

case "${1:-build}" in
  doctor) doctor ;;
  build)
    doctor >/dev/null || { doctor; exit 1; }
    if [[ ! -f developer_key ]]; then
      echo "making developer_key (your private signing key: keep it, don't share it)"
      openssl genrsa 4096 2>/dev/null | openssl pkcs8 -topk8 -nocrypt -outform DER -out developer_key
    fi
    [[ -f source/Secrets.mc ]] || node scripts/secret.mjs
    [[ -f resources/fonts/fonts.xml && -f source/Layout.mc ]] || node scripts/gen.mjs
    SDK="$(sdk_dir)"
    mkdir -p bin
    "$SDK/bin/monkeyc" -d "$DEVICE" -f monkey.jungle -o "$OUT" -y developer_key -w
    echo "built $OUT"
    ;;
  sim)
    "$0" build
    SDK="$(sdk_dir)"
    pgrep -f "ConnectIQ.app" >/dev/null || { open "$SDK/bin/ConnectIQ.app" 2>/dev/null || "$SDK/bin/connectiq" & sleep 4; }
    "$SDK/bin/monkeydo" "$OUT" "$DEVICE"
    ;;
  *) echo "usage: $0 build|sim|doctor"; exit 2 ;;
esac
