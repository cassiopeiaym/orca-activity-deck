import threading

import gi

gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk

from bridge_host import BridgeError, config_path, configure_owner, connect, disconnect, owner_access, owner_access_path, service_status, usb_devices

STATE_LABELS = {
    "stopped": "중지됨",
    "waiting": "단말 재연결 대기 중",
    "connected": "연결됨",
    "error": "연결 설정 확인 필요",
}
DEVICE_LABELS = {"device": "승인됨", "unauthorized": "폰에서 USB 디버깅 승인 필요", "offline": "오프라인"}


class BridgeWindow(Gtk.Window):
    def __init__(self):
        super().__init__(title="Orca Activity Deck USB Bridge")
        self.set_default_size(440, -1)
        self.set_border_width(20)
        self.connect("destroy", Gtk.main_quit)
        self.busy = False
        self.loaded = False

        content = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12)
        self.add(content)
        self.status = Gtk.Label(label="브리지 상태 확인 중", xalign=0)
        self.status.set_line_wrap(True)
        self.status.set_selectable(True)
        content.pack_start(self.status, False, False, 0)

        content.pack_start(Gtk.Label(label="USB 단말", xalign=0), False, False, 0)
        self.devices = Gtk.ComboBoxText()
        self.devices.connect("changed", self.update_buttons)
        content.pack_start(self.devices, False, False, 0)
        content.pack_start(Gtk.Label(label="연결 모드", xalign=0), False, False, 0)
        self.mode = Gtk.ComboBoxText()
        self.mode.append("demo", "데모")
        self.mode.append("live", "Ubuntu의 Orca · 조회")
        self.mode.append("owner", "Orca · 응답")
        self.mode.append("remote", "페어링된 Orca · 수동 설정")
        self.mode.set_active_id("demo")
        content.pack_start(self.mode, False, False, 0)

        actions = Gtk.Box(spacing=8)
        self.start = Gtk.Button(label="USB 브리지 연결")
        self.start.get_style_context().add_class("suggested-action")
        self.start.connect("clicked", self.start_bridge)
        self.stop = Gtk.Button(label="중지")
        self.stop.connect("clicked", lambda *_: self.refresh(lambda: disconnect(config_path())))
        self.owner_setup = Gtk.Button(label="Orca 응답 설정")
        self.owner_setup.connect("clicked", self.setup_owner)
        actions.pack_start(self.start, False, False, 0)
        actions.pack_start(self.stop, False, False, 0)
        actions.pack_start(self.owner_setup, False, False, 0)
        content.pack_start(actions, False, False, 0)
        hint = Gtk.Label(
            label="Orca에 응답하려면 ‘Orca 응답 설정’에서 이 컴퓨터의 Orca를 연결하세요. 폰에는 브리지 토큰만 입력하면 됩니다.",
            xalign=0,
        )
        hint.set_line_wrap(True)
        content.pack_start(hint, False, False, 0)
        self.current_status = "stopped"
        self.refresh()
        GLib.timeout_add_seconds(3, self.poll)

    def poll(self):
        self.refresh()
        return True

    def update_buttons(self, *_):
        self.start.set_sensitive(not self.busy and self.devices.get_active_id() is not None)
        self.stop.set_sensitive(not self.busy and self.current_status != "stopped")
        self.owner_setup.set_sensitive(not self.busy)

    def show_owner_token(self, token):
        dialog = Gtk.MessageDialog(transient_for=self, modal=True, message_type=Gtk.MessageType.INFO,
                                   buttons=Gtk.ButtonsType.CLOSE, text="Android에 입력할 USB 브리지 토큰")
        dialog.format_secondary_text("Android 앱의 USB 브리지 설정에 아래 토큰을 붙여 넣으세요.")
        entry = Gtk.Entry(text=token, editable=False, width_chars=42)
        dialog.get_message_area().pack_start(entry, False, False, 0)
        dialog.show_all()
        entry.grab_focus()
        entry.select_region(0, -1)
        dialog.run()
        dialog.destroy()
        return False

    def setup_owner(self, *_):
        config = config_path()
        dialog = Gtk.Dialog(title="Orca 응답 설정", transient_for=self, modal=True)
        dialog.add_button("취소", Gtk.ResponseType.CANCEL)
        if owner_access_path(config).is_file():
            dialog.add_button("저장한 토큰 보기", Gtk.ResponseType.APPLY)
        dialog.add_button("Orca 연결", Gtk.ResponseType.OK)
        box = dialog.get_content_area()
        box.set_spacing(10)
        box.set_border_width(12)
        hint = Gtk.Label(label="Ubuntu의 Orca에서 Settings → Remote Orca Servers로 이동해 런타임 연결 링크를 발급하세요. 같은 컴퓨터용 연결을 선택할 수 있습니다.", xalign=0)
        hint.set_line_wrap(True)
        hint.set_max_width_chars(54)
        entry = Gtk.Entry(placeholder_text="orca://pair?code=…", visibility=False, activates_default=True)
        box.pack_start(hint, False, False, 0)
        box.pack_start(entry, False, False, 0)
        dialog.set_default_response(Gtk.ResponseType.OK)
        dialog.show_all()
        result = dialog.run()
        link = entry.get_text()
        dialog.destroy()
        if result == Gtk.ResponseType.OK:
            def save():
                access = configure_owner(config, link)
                GLib.idle_add(self.owner_ready, access["token"])
            self.refresh(save)
        elif result == Gtk.ResponseType.APPLY:
            self.show_owner_token(owner_access(config)["token"])

    def owner_ready(self, token):
        self.mode.set_active_id("owner")
        return self.show_owner_token(token)

    def start_bridge(self, *_):
        serial = self.devices.get_active_id()
        mode = self.mode.get_active_id()
        if serial and mode:
            self.refresh(lambda: connect(config_path(), serial, mode))

    def refresh(self, action=None):
        if self.busy:
            return
        self.busy = True
        self.update_buttons()
        if action:
            self.status.set_text("요청 처리 중…")

        def work():
            error = None
            try:
                if action:
                    action()
            except (BridgeError, OSError, ValueError) as failure:
                error = str(failure)
            try:
                state = service_status()
                devices = usb_devices()
            except (BridgeError, OSError, ValueError) as failure:
                state, devices = {"status": "error"}, []
                error = error or str(failure)
            GLib.idle_add(self.show_status, state, devices, error, bool(action))
        threading.Thread(target=work, daemon=True).start()

    def show_status(self, state, devices, error, requested):
        selected = self.devices.get_active_id() or state.get("serial")
        self.devices.remove_all()
        for device in devices:
            label = DEVICE_LABELS.get(device.state, device.state)
            self.devices.append(device.serial, f"{device.serial} · {label}")
        if selected and any(device.serial == selected for device in devices):
            self.devices.set_active_id(selected)
        elif len(devices) == 1:
            self.devices.set_active(0)
        if not self.loaded and state.get("mode"):
            self.mode.set_active_id(state["mode"])
        self.loaded = True
        self.current_status = state["status"]
        label = STATE_LABELS.get(self.current_status, self.current_status)
        service_line = f"{label} · {state['serial']}" if state.get("serial") else label
        detail = state.get("message") or (error if not requested else None)
        self.status.set_text(f"{service_line}\n{detail}" if detail else service_line)
        self.busy = False
        self.update_buttons()
        if error and requested:
            dialog = Gtk.MessageDialog(transient_for=self, modal=True, message_type=Gtk.MessageType.ERROR,
                                       buttons=Gtk.ButtonsType.CLOSE, text="USB 브리지 요청 실패")
            dialog.format_secondary_text(error)
            dialog.connect("response", lambda current, *_: current.destroy())
            dialog.show()
        return False


def main():
    window = BridgeWindow()
    window.show_all()
    Gtk.main()


if __name__ == "__main__":
    main()
