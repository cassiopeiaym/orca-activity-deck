import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bridge_host as host


class UsbControlTests(unittest.TestCase):
    def test_configured_owner_mode_enables_replies_with_a_reusable_private_token(self):
        with tempfile.TemporaryDirectory() as folder, \
             patch.object(host, "run", side_effect=["first-credential", "second-credential"]):
            config = Path(folder) / "config.json"
            first = host.configure_owner(config, "orca://pair?code=firstfixture")
            second = host.configure_owner(config, "orca://pair?code=secondfixture")
            environment = host.bridge_environment(config, "owner", {"ORCA_BRIDGE_ENABLE_WRITES": "1"})
            self.assertEqual(first["token"], second["token"])
            self.assertNotEqual(first["session"], second["session"])
            self.assertEqual(host.owner_access_path(config).stat().st_mode & 0o777, 0o600)
            self.assertEqual(environment["ORCA_BRIDGE_MODE"], "remote")
            self.assertEqual(environment["ORCA_BRIDGE_ENABLE_REPLIES"], "1")
            self.assertEqual(environment["ORCA_BRIDGE_ENABLE_WRITES"], "0")
            self.assertEqual(environment["ORCA_BRIDGE_TOKEN"], second["token"])
            self.assertEqual(environment["ORCA_BRIDGE_OWNER_ACCESS_FILE"], str(host.owner_access_path(config)))
            self.assertEqual(second["credential"], "second-credential")
            self.assertNotIn("ORCA_BRIDGE_TOKEN", host.bridge_environment(config, "live", {}))
            with self.assertRaisesRegex(host.BridgeError, "runtime pairing link"):
                host.configure_owner(config, "100.64.1.2:6768")
            self.assertEqual(host.read_json(host.owner_access_path(config)), second)

    def test_lists_usb_device_and_permissions_without_wifi_or_emulator(self):
        rows = host.parse_devices("""List of devices attached
phone-1 device usb:1-2 product:demo transport_id:9
phone-2 unauthorized usb:1-3 transport_id:10
emulator-5554 device product:sdk transport_id:2
192.168.1.40:5555 device product:remote transport_id:4
phone-3 no permissions usb:1-4 transport_id:11
""")
        self.assertEqual(rows, [
            host.Device("phone-1", "device", "9"),
            host.Device("phone-2", "unauthorized", "10"),
            host.Device("phone-3", "no permissions", "11"),
        ])
        self.assertEqual(host.select_device(rows, None), rows[0])
        with self.assertRaisesRegex(host.BridgeError, "authorization"):
            host.select_device(rows, "phone-2")
        with self.assertRaisesRegex(host.BridgeError, "USB"):
            host.select_device(rows, "emulator-5554")

    def test_recognizes_libusb_device_from_linux_usb_interfaces(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "1-2").mkdir()
            (root / "1-2" / "serial").write_text("phone-1\n")
            interface = root / "1-2:1.0"
            interface.mkdir()
            for field, value in (("bInterfaceClass", "ff"), ("bInterfaceSubClass", "42"),
                                 ("bInterfaceProtocol", "01")):
                (interface / field).write_text(value)
            self.assertEqual(host.physical_adb_serials(root), {"phone-1"})
        rows = host.parse_devices(
            "phone-1 device product:demo transport_id:9\n192.168.1.40:5555 device transport_id:8",
            {"phone-1"},
        )
        self.assertEqual(rows, [host.Device("phone-1", "device", "9")])

    def test_requires_explicit_selection_when_multiple_devices_are_ready(self):
        rows = [host.Device("one", "device", "2"), host.Device("two", "device", "3")]
        with self.assertRaisesRegex(host.BridgeError, "select"):
            host.select_device(rows, None)
        self.assertEqual(host.select_device(rows, "two"), rows[1])

    def test_reverse_rule_belongs_to_one_transport_and_restores_after_replug(self):
        bridge = host.UsbForwarding("phone")
        first = host.Device("phone", "device", "2")
        second = host.Device("phone", "device", "5")
        with patch.object(host, "usb_devices", side_effect=[[first], [first], [], [second], [second]]), \
             patch.object(host, "adb", side_effect=[
                 "", "", "UsbFfs tcp:18765 tcp:18765", "", "",
                 "UsbFfs tcp:18765 tcp:18765", "",
             ]) as adb:
            self.assertEqual(bridge.refresh(), "connected")
            self.assertEqual(bridge.refresh(), "connected")
            self.assertEqual(bridge.refresh(), "waiting")
            self.assertEqual(bridge.refresh(), "connected")
            bridge.close()
        self.assertEqual(adb.call_args_list, [
            call("-t", "2", "reverse", "--list"),
            call("-t", "2", "reverse", "--no-rebind", "tcp:18765", "tcp:18765"),
            call("-t", "2", "reverse", "--list"),
            call("-t", "5", "reverse", "--list"),
            call("-t", "5", "reverse", "--no-rebind", "tcp:18765", "tcp:18765"),
            call("-t", "5", "reverse", "--list"),
            call("-t", "5", "reverse", "--remove", "tcp:18765"),
        ])

    def test_existing_reverse_rule_is_left_alone(self):
        bridge = host.UsbForwarding("phone")
        with patch.object(host, "usb_devices", return_value=[host.Device("phone", "device", "2")]), \
             patch.object(host, "adb", return_value="UsbFfs tcp:18765 tcp:18765") as adb:
            with self.assertRaisesRegex(host.BridgeError, "already"):
                bridge.refresh()
            bridge.close()
        adb.assert_called_once_with("-t", "2", "reverse", "--list")

    def test_keeps_its_reverse_rule_when_the_same_transport_returns_online(self):
        bridge = host.UsbForwarding("phone")
        ready = host.Device("phone", "device", "2")
        offline = host.Device("phone", "offline", "2")
        with patch.object(host, "usb_devices", side_effect=[[ready], [offline], [ready], [ready]]), \
             patch.object(host, "adb", side_effect=["", "", "UsbFfs tcp:18765 tcp:18765",
                                                   "UsbFfs tcp:18765 tcp:18765", ""]) as adb:
            self.assertEqual(bridge.refresh(), "connected")
            self.assertEqual(bridge.refresh(), "waiting")
            self.assertEqual(bridge.refresh(), "connected")
            bridge.close()
        self.assertEqual(adb.call_args_list[-1], call("-t", "2", "reverse", "--remove", "tcp:18765"))

    def test_same_mode_and_device_can_be_controlled_from_multiple_sessions(self):
        with tempfile.TemporaryDirectory() as folder, \
             patch.object(host, "usb_devices", return_value=[host.Device("phone", "device", "2")]), \
             patch.object(host, "systemctl", return_value="active") as systemctl, \
             patch.object(host, "service_status", return_value={"status": "connected"}) as status:
            config = Path(folder) / "config.json"
            host.write_json(config, {"serial": "phone", "mode": "live"})
            result = host.connect(config, "phone", "live")
        self.assertEqual(result, {"status": "connected"})
        self.assertEqual(systemctl.call_args_list, [call("is-active", check=False)])
        status.assert_called_once()


if __name__ == "__main__":
    unittest.main()
