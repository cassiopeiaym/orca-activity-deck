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

## Refresh the board

The app refreshes every bot's deck and the open Item every five seconds while visible. A Bot filter only changes which cards are displayed. Opening a card applies its latest status to the board and counts as soon as the detail loads.

## Reply to Needs You

Open a Needs You Item, choose an option, and select **Submit Reply**. Orca must expose a supported single-choice question with an owner connection.

| App | Owner connection |
| --- | --- |
| macOS, Windows, and Ubuntu desktop | Choose **Open Remote Orca** and use an Orca runtime pairing link. You can pair with an Orca runtime on the same computer. |
| Android Remote | Pair with a supported private Orca runtime. The app enables single-choice replies when the server supports the required question and request identifiers. |
| Android USB | Pair the host bridge to Orca using the steps below. The phone connects through the USB cable and the bridge token. |
| Web | Sign in as the server's owner and pair the web server to Orca. Its administrator enables owner writes with `ORCA_WEB_ENABLE_WRITES=1`. Viewer accounts can read Items. |

### Enable Android USB replies on Ubuntu

The **Local Orca** bridge mode reads Items. The **Orca Replies** bridge mode lets the phone answer supported questions over the same USB cable.

1. In the Orca app on Ubuntu, open **Settings → Remote Orca Servers** and issue a runtime pairing link. Select **This computer only** when available for Orca running on the USB host.
2. Open **Orca Activity Deck USB Bridge**, select **Set up Orca replies** (`Orca 응답 설정`), and paste the link. The bridge pairs to Orca and displays a USB token. Choose **Orca Replies** (`Orca · 응답`) and connect the selected phone.
3. In the Android app, open **USB Bridge**, enter the token shown on Ubuntu, and reconnect. Open the Item, select a reply, and choose **Submit Reply**. The stored Ubuntu credential and token are reused on later connections.

To set this up over SSH, run `orca-usb-bridge setup-owner`, paste the runtime link, and press Enter. Copy the returned token privately and run `orca-usb-bridge connect --mode owner`. Run `orca-usb-bridge owner-token` to show the saved token again.

## License

The project is available under the [MIT License](LICENSE). Bundled third-party code retains its original notices.
