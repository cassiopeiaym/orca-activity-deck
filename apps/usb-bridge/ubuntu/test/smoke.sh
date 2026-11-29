#!/usr/bin/env bash
set -euo pipefail

tests=$(cd "$(dirname "$0")" && pwd)
fixture=$(mktemp -d)
override="$HOME/.config/systemd/user/orca-usb-bridge.service.d"
test ! -e "$override/usb-smoke.conf"
mkdir -p "$override"
install -m 755 "$tests/fake-adb" "$fixture/adb"
printf '2\n' > "$fixture/transport"
printf '[Service]\nEnvironment=PATH=%s:/usr/bin:/bin\n' "$fixture" > "$override/usb-smoke.conf"
cleanup() {
  result=$?
  if (( result )); then
    journalctl --user -u orca-usb-bridge.service -n 30 --no-pager || true
  fi
  systemctl --user stop orca-usb-bridge.service || true
  unlink "$override/usb-smoke.conf"
  systemctl --user daemon-reload
  exit "$result"
}
trap cleanup EXIT
export PATH="$fixture:$PATH"
systemctl --user daemon-reload
orca-usb-bridge devices | grep -F 'fixture-phone'
orca-usb-bridge connect
test -f "$fixture/forward-2"
curl --fail --silent http://127.0.0.1:18765/api/health | python3 -c 'import json,sys; assert json.load(sys.stdin)["mode"] == "demo"'
curl --fail --silent http://127.0.0.1:18765/api/bots | python3 -c 'import json,sys; assert len(json.load(sys.stdin)["bots"]) == 2'
xvfb-run -a python3 "$tests/gui_smoke.py" /usr/lib/orca-usb-bridge
orca-usb-bridge status | grep -F connected
touch "$fixture/unplugged"
for attempt in {1..10}; do
  if orca-usb-bridge status | grep -q waiting; then break; fi
  sleep 1
done
orca-usb-bridge status | grep -F waiting
printf '5\n' > "$fixture/transport"
unlink "$fixture/unplugged"
for attempt in {1..10}; do
  if test -f "$fixture/forward-5"; then break; fi
  sleep 1
done
test -f "$fixture/forward-5"
orca-usb-bridge disconnect
test ! -e "$fixture/forward-5"
orca-usb-bridge status | grep -F stopped
printf 'INSTALLED_USB_BRIDGE_OK\n'
