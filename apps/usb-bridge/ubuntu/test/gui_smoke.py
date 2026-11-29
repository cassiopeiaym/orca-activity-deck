import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(sys.argv[1])))
from bridge_gui import BridgeWindow, Gtk

window = BridgeWindow()
assert window.get_title() == "Orca Activity Deck USB Bridge"
window.show_all()


def wait_until(predicate):
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        while Gtk.events_pending():
            Gtk.main_iteration_do(False)
        if predicate() and not window.busy:
            return
        time.sleep(0.05)
    raise AssertionError(f"GUI did not reach the expected state: {window.status.get_text()}")


wait_until(lambda: window.current_status == "connected" and "fixture-phone" in window.status.get_text())
window.stop.clicked()
wait_until(lambda: window.current_status == "stopped")
window.start.clicked()
wait_until(lambda: window.current_status == "connected" and "fixture-phone" in window.status.get_text())
print("GUI_AND_SSH_SHARE_USB_BRIDGE_OK")
