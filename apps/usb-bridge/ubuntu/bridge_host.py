import argparse
import contextlib
import fcntl
import json
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

PORT = 18765
ADDRESS = f"tcp:{PORT}"
SERVICE = "orca-usb-bridge.service"
MODES = ("demo", "live", "owner", "remote")
INSTALL_DIR = Path(__file__).resolve().parent


class BridgeError(Exception):
    pass


@dataclass(frozen=True)
class Device:
    serial: str
    state: str
    transport: str


def run(command, timeout, check=True, input_text=None):
    try:
        result = subprocess.run(command, input=input_text, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise BridgeError(f"{command[0]} could not complete: {error}") from error
    if check and result.returncode:
        raise BridgeError(result.stderr.strip() or result.stdout.strip() or f"{command[0]} exited with {result.returncode}")
    return result.stdout.strip()


def adb(*args):
    return run(["adb", *args], timeout=5)


def systemctl(*args, check=True):
    return run(["systemctl", "--user", args[0], SERVICE, *args[1:]], timeout=55, check=check)


def parse_devices(output, physical_serials=()):
    devices = []
    for line in output.splitlines():
        fields = line.split()
        if len(fields) < 3:
            continue
        if fields[0] not in physical_serials and not any(value.startswith("usb:") for value in fields[2:]):
            continue
        transport = next((value.removeprefix("transport_id:") for value in fields[2:]
                          if value.startswith("transport_id:")), "")
        state = "no permissions" if fields[1:3] == ["no", "permissions"] else fields[1]
        devices.append(Device(fields[0], state, transport))
    return devices


def physical_adb_serials(root=Path("/sys/bus/usb/devices")):
    serials = set()
    # ADB's libusb backend omits the usb: field from its device listing.
    for entry in root.glob("*:*/bInterfaceClass"):
        interface = entry.parent
        try:
            if (entry.read_text().strip(), (interface / "bInterfaceSubClass").read_text().strip(),
                    (interface / "bInterfaceProtocol").read_text().strip()) != ("ff", "42", "01"):
                continue
            port = interface.name.split(":", 1)[0]
            serial = (root / port / "serial").read_text().strip()
            if serial:
                serials.add(serial)
        except (OSError, UnicodeError):
            continue
    return serials


def usb_devices():
    return parse_devices(adb("devices", "-l"), physical_adb_serials())


def select_device(devices, serial):
    if serial:
        device = next((entry for entry in devices if entry.serial == serial), None)
        if not device:
            raise BridgeError("The selected Android device is not visible over USB.")
        if device.state != "device":
            raise BridgeError("The USB device needs authorization. Unlock the phone and approve USB debugging.")
        if device.transport.isdecimal():
            return device
        raise BridgeError("The USB device has no ADB transport ID. Reconnect the cable and try again.")
    ready = [entry for entry in devices if entry.state == "device" and entry.transport.isdecimal()]
    if len(ready) == 1:
        return ready[0]
    if ready:
        raise BridgeError("Multiple USB devices are ready. Run 'orca-usb-bridge devices' and select a serial.")
    if devices:
        raise BridgeError("No USB device is authorized. Unlock the phone and approve USB debugging.")
    raise BridgeError("No Android device is visible over USB. Use a data cable and enable USB debugging.")


class UsbForwarding:
    def __init__(self, serial):
        self.serial = serial
        self.transport = None

    @staticmethod
    def mapping(transport):
        for line in adb("-t", transport, "reverse", "--list").splitlines():
            fields = line.split()
            if len(fields) >= 2 and fields[-2] == ADDRESS:
                return fields[-1]
        return None

    def refresh(self):
        device = next((entry for entry in usb_devices() if entry.serial == self.serial), None)
        if not device or device.state != "device" or not device.transport.isdecimal():
            return "waiting"
        mapping = self.mapping(device.transport)
        if self.transport == device.transport and mapping == ADDRESS:
            return "connected"
        self.transport = None
        if mapping:
            raise BridgeError(f"Port {PORT} already has an ADB reverse rule on this device.")
        adb("-t", device.transport, "reverse", "--no-rebind", ADDRESS, ADDRESS)
        self.transport = device.transport
        return "connected"

    def close(self):
        if not self.transport:
            return
        attached = any(device.serial == self.serial and device.transport == self.transport and device.state == "device"
                       for device in usb_devices())
        if attached and self.mapping(self.transport) == ADDRESS:
            adb("-t", self.transport, "reverse", "--remove", ADDRESS)


def read_json(path, fallback=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return fallback


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        temporary = Path(handle.name)
        try:
            json.dump(value, handle)
            handle.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


@contextlib.contextmanager
def control_lock(config):
    config.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with config.with_suffix(".lock").open("a", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def config_path():
    return Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "orca-usb-bridge" / "config.json"


def owner_access_path(config):
    return config.with_name("owner-access.json")


def configure_owner(config, pairing_link):
    link = pairing_link.strip()
    if len(link) > 8192 or not re.fullmatch(r"orca://pair\?code=[A-Za-z0-9_-]+", link):
        raise BridgeError("Paste an Orca runtime pairing link from the Ubuntu host's Orca settings.")
    with control_lock(config):
        credential = run([INSTALL_DIR / "node", INSTALL_DIR / "bridge.cjs", "--pair-owner"],
                         timeout=30, input_text=link)
        previous = read_json(owner_access_path(config), {})
        access = {"token": previous.get("token") or secrets.token_hex(32),
                  "session": secrets.token_hex(16), "credential": credential}
        write_json(owner_access_path(config), access)
        return access


def owner_access(config):
    access = read_json(owner_access_path(config))
    if not isinstance(access, dict) or not all(isinstance(access.get(key), str) and access[key]
                                              for key in ("token", "credential", "session")):
        raise BridgeError("Set up owner replies with the launcher or 'orca-usb-bridge setup-owner' first.")
    return access


def bridge_environment(config, mode, inherited):
    environment = {**inherited, "ORCA_BRIDGE_MODE": "remote" if mode == "owner" else mode,
                   "ORCA_BRIDGE_PORT": str(PORT), "ORCA_BRIDGE_ENABLE_WRITES": "0"}
    if mode == "owner":
        access = owner_access(config)
        environment.update(ORCA_BRIDGE_OWNER_ACCESS_FILE=str(owner_access_path(config)),
                           ORCA_BRIDGE_TOKEN=access["token"], ORCA_BRIDGE_ENABLE_REPLIES="1")
    elif mode == "remote":
        environment.setdefault("ORCA_BRIDGE_CREDENTIAL_FILE", str(config.with_name("owner-session")))
    else:
        environment.pop("ORCA_BRIDGE_PAIRING_CODE", None)
        environment.pop("ORCA_BRIDGE_PAIRING_FILE", None)
    return environment


def service_status():
    runtime = Path(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}")
    return read_json(runtime / "orca-usb-bridge" / "status.json", {"status": "stopped"})


def connect(config, serial, mode):
    if mode not in MODES:
        raise BridgeError("Choose demo, live, owner, or paired Orca mode.")
    with control_lock(config):
        serial = select_device(usb_devices(), serial).serial
        requested = {"serial": serial, "mode": mode}
        if mode == "owner":
            requested["setup"] = owner_access(config)["session"]
        previous = read_json(config)
        active = systemctl("is-active", check=False) == "active"
        if active and previous == requested:
            status = service_status()
            if status["status"] == "error":
                raise BridgeError(status["message"])
            return status

        if active:
            systemctl("stop")
        try:
            write_json(config, requested)
            systemctl("start")
            status = service_status()
            if status["status"] == "error":
                raise BridgeError(status["message"])
            return status
        except (BridgeError, OSError) as error:
            with contextlib.suppress(BridgeError):
                systemctl("stop")
            if previous is None:
                config.unlink(missing_ok=True)
            else:
                write_json(config, previous)
            if active:
                try:
                    systemctl("start")
                except BridgeError as restore_error:
                    raise BridgeError(f"{error}. Previous bridge could not be restored: {restore_error}") from error
            raise


def disconnect(config):
    with control_lock(config):
        systemctl("stop")


def notify_ready():
    address = os.environ.get("NOTIFY_SOCKET")
    if address:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as notifier:
            notifier.sendto(b"READY=1", "\0" + address[1:] if address.startswith("@") else address)


def wait_for_bridge(process, mode, token, stop):
    headers = {}
    if token:
        headers["X-Orca-Bridge-Token"] = token
    request = urllib.request.Request(f"http://127.0.0.1:{PORT}/api/health", headers=headers)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for _ in range(30):
        if process.poll() is not None:
            break
        try:
            with opener.open(request, timeout=0.25) as response:
                health = json.load(response)
            if health.get("ok") is True and health.get("mode") == mode and process.poll() is None:
                return
        except (OSError, ValueError, urllib.error.URLError):
            pass
        if stop.wait(0.2):
            break
    raise BridgeError(f"The loopback bridge could not start on port {PORT}. Check the user service journal.")


def serve():
    config_file = config_path()
    config = read_json(config_file)
    if not isinstance(config, dict) or not isinstance(config.get("serial"), str) or config.get("mode") not in MODES:
        raise BridgeError("Configure a USB device with 'orca-usb-bridge connect' first.")
    mode = config["mode"]
    if mode == "live" and not shutil.which("orca-ide"):
        raise BridgeError("Live mode requires the local orca-ide command.")
    runtime = os.environ.get("RUNTIME_DIRECTORY")
    if not runtime:
        raise BridgeError("Start this command with the packaged systemd user service.")
    status_path = Path(runtime) / "status.json"
    with socket.socket() as probe:
        probe.settimeout(0.25)
        if probe.connect_ex(("127.0.0.1", PORT)) == 0:
            raise BridgeError(f"Port {PORT} is already in use on this computer.")

    stop = threading.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: stop.set())
    environment = bridge_environment(config_file, mode, os.environ)
    process = subprocess.Popen([INSTALL_DIR / "node", INSTALL_DIR / "bridge.cjs"], env=environment)
    forwarding = UsbForwarding(config["serial"])
    try:
        wait_for_bridge(process, environment["ORCA_BRIDGE_MODE"], environment.get("ORCA_BRIDGE_TOKEN"), stop)
        last = None
        while not stop.is_set():
            if process.poll() is not None:
                raise BridgeError(f"The loopback bridge exited with code {process.returncode}.")
            state = {"serial": config["serial"], "mode": mode}
            try:
                state["status"] = forwarding.refresh()
            except BridgeError as error:
                state.update(status="error", message=str(error))
            if state != last:
                write_json(status_path, state)
                if last is None:
                    notify_ready()
                last = state
            stop.wait(2)
    finally:
        with contextlib.suppress(BridgeError):
            forwarding.close()
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=4)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def main():
    parser = argparse.ArgumentParser(prog="orca-usb-bridge", description="Manage the Orca Activity Deck USB bridge on Ubuntu.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("devices", help="List Android devices connected over USB.")
    commands.add_parser("status", help="Show the user service and USB connection status.")
    commands.add_parser("setup-owner", help="Read an Orca runtime pairing link from stdin and show the phone's USB token.")
    commands.add_parser("owner-token", help="Show the configured token for the Android app.")
    start = commands.add_parser("connect", help="Start the bridge and configure the selected device.")
    start.add_argument("serial", nargs="?")
    start.add_argument("--mode", choices=MODES, default="demo")
    commands.add_parser("disconnect", help="Stop the bridge and remove its USB forwarding.")
    commands.add_parser("serve", help=argparse.SUPPRESS)
    args = parser.parse_args()
    try:
        if args.command == "devices":
            for device in usb_devices():
                print(f"{device.serial}\t{device.state}")
        elif args.command == "status":
            print(json.dumps(service_status()))
        elif args.command == "setup-owner":
            print(configure_owner(config_path(), sys.stdin.readline(8193))["token"])
        elif args.command == "owner-token":
            print(owner_access(config_path())["token"])
        elif args.command == "connect":
            print(json.dumps(connect(config_path(), args.serial, args.mode)))
        elif args.command == "disconnect":
            disconnect(config_path())
        else:
            serve()
    except (BridgeError, OSError, ValueError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
