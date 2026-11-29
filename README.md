# Orca Activity Deck

Orca Activity Deck is an independent companion for Orca Bot Items. View Items across Bots, follow handoffs in Flow, and respond or change status when your connection permits it. Deck shows Items by Bot.

[Download preview builds](https://github.com/cassiopeiaym/orca-activity-deck/releases)

## Install

| Platform | Release asset | Setup |
| --- | --- | --- |
| macOS (Apple Silicon) | `.dmg` | Open the image and move **Orca Activity Deck** to Applications. If you installed an earlier preview, quit it and remove its old app bundle from Applications after opening the new app. |
| Windows (x64 or ARM64) | `-setup.exe` | Choose the installer for your system architecture. |
| Ubuntu desktop (amd64 or arm64) | `orca-activity-deck-*-linux-*.deb` | Install the matching file with `sudo apt install ./FILE.deb`. |
| Ubuntu USB bridge (amd64 or arm64) | `orca-activity-deck-usb-bridge_*.deb` | Install the package and open **Orca Activity Deck USB Bridge**, or run `orca-usb-bridge connect` over SSH. |
| Android | Signed `.apk` | Install the APK on the phone. Choose Remote Orca or USB Bridge in the app. |
| Web server | `orca-activity-deck-web-*.tar.gz` | Extract the archive and follow the included setup guide. |

Release asset names start with `orca-activity-deck`. Check the download against `SHA256SUMS.txt` listed in the release.

## Connect

- Start in Demo mode to try synthetic Items. The desktop and Android apps have an **Orca Connection Guide** in settings.
- Use an Orca runtime pairing link for remote connections. For Android USB, enable USB debugging, approve the attached Ubuntu host, start its USB bridge and choose **USB Bridge** on the phone.
- Run desktop builds with Node.js 24 and `npm ci`, followed by `npm test` and `npm run build`. Component build workflows are in `.github/workflows/`.

## License

The project is available under the [MIT License](LICENSE). Bundled third-party code retains its original notices.
