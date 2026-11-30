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

## Reply to Needs You

Open a Needs You Item, choose an option, and select **Submit Reply**. Orca must expose a supported single-choice question with an owner connection.

| App | Owner connection |
| --- | --- |
| macOS, Windows, and Ubuntu desktop | Choose **Open Remote Orca** and use an Orca runtime pairing link. You can pair with an Orca runtime on the same computer. |
| Android Remote | Pair with a supported private Orca runtime. The app enables single-choice replies when the server supports the required question and request identifiers. |
| Android USB | Pair the host bridge to Orca using the steps below. The phone connects through the USB cable and the bridge token. |
| Web | Sign in as the server's owner and pair the web server to Orca. Its administrator enables owner writes with `ORCA_WEB_ENABLE_WRITES=1`. Viewer accounts can read Items. |

### Enable Android USB replies on Ubuntu

1. Issue a one-time runtime pairing link on the Orca host using **Settings → Remote Orca Servers** or its Orca pairing CLI. Save it in a file readable only by the Ubuntu bridge user.
2. In `~/.config/orca-usb-bridge/bridge.env`, set the following values. Use an absolute path to the link file and a private bridge token generated with `openssl rand -hex 32`. Use file permissions `600` for both files.

   ```text
   ORCA_BRIDGE_PAIRING_FILE=/home/YOUR_USER/.config/orca-usb-bridge/pairing-link
   ORCA_BRIDGE_ENABLE_REPLIES=1
   ORCA_BRIDGE_TOKEN=YOUR_GENERATED_TOKEN
   ```

3. Choose **Paired Orca** in the Ubuntu USB Bridge launcher or run `orca-usb-bridge connect --mode remote`. The first connection saves the device credential in the bridge user's `owner-session` file for later restarts.
4. Open **USB Bridge** in the Android app and enter the same bridge token. Use **Submit Reply** inside the Item. The host option enables replies only.

## License

The project is available under the [MIT License](LICENSE). Bundled third-party code retains its original notices.
