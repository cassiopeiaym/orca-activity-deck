# Orca Activity Deck

Orca Activity Deck is an independent companion for Orca Bot Items. Use **Deck** to see which Items need attention across your Bots. Use **Flow** to follow work from an Item's starting conversation into the Bots and workers it delegated to. With a supported owner connection, you can answer a question while keeping the original conversation in Orca.

[Download the preview builds](https://github.com/cassiopeiaym/orca-activity-deck/releases)

[Install](#install) · [Use Deck and Flow](#use-deck-and-flow) · [Choose a connection](#choose-a-connection) · [Troubleshoot](#troubleshoot) · [Build from source](#build-from-source)

![English Deck with six synthetic Items grouped under Release Bot and Operations Bot. Cards labelled Needs You are waiting for a reply.](screenshots/deck.png)

The screenshots use English and synthetic data. For your own board, Bot, Item and conversation titles come from Orca.

## Install

Download the release asset for your device. The previews are listed on the Releases page, with file hashes in `SHA256SUMS.txt`.

| Where you want to use it | Download | How to open it |
| --- | --- | --- |
| macOS on Apple Silicon | `-mac-arm64.dmg` | Open the disk image, drag **Orca Activity Deck** to Applications, then launch it from Applications. Quit the old copy before replacing it. |
| Windows on x64 or Arm64 | `-windows-x64-setup.exe` or `-windows-arm64-setup.exe` | Run the installer for your architecture and open **Orca Activity Deck** from Start. |
| Ubuntu desktop | `-linux-amd64.deb` or `-linux-arm64.deb` | Run `sudo apt install ./FILE.deb` with the actual filename, then open **Orca Activity Deck** from the app menu. Check your architecture with `dpkg --print-architecture`. |
| Android phone or tablet | Signed `.apk` | Open the APK on the device. Choose **Remote Orca** for a private network or **USB Bridge** for a cable. Install the next signed preview over the previous one to update. |
| Ubuntu USB host for Android | `orca-activity-deck-usb-bridge_*.deb` | Install the matching DEB, then open **Orca Activity Deck USB Bridge** or run `orca-usb-bridge` from SSH. The phone also needs the signed Android APK. |
| Browser | `orca-activity-deck-web-*.tar.gz` | Run the extracted bundle on an HTTPS host, then open its address in your browser. The archive includes a deployment README and account and certificate helpers. |

For Android, an APK from a different signer can cause Android to reject an update. Use signed APKs from the same release page. To check an individual downloaded file, compare its SHA-256 with the corresponding entry in `SHA256SUMS.txt`.

## Use Deck and Flow

Open **Explore Demo First** on the initial connection screen to practice. Demo Items and replies are synthetic. The **Deck** and **Flow** tabs stay at the top, and the menu contains connection settings, refresh and fullscreen where available. English is the default. Choose Korean under **Menu → Settings → Display & Language**.

### Deck and automatic refresh

- The status strip shows totals for the selected **Bot** scope. Tap a status chip or use the **Status** selector to filter the visible cards. For example, **All Bots → Needs You** shows Items waiting for a decision across Bots.
- Select a card to read its latest detail. A status update returned by the detail request is applied to that card and the status totals.
- While the app is visible, the board and any open Item are refreshed every five seconds. Use **Menu → Refresh** for an immediate check. The sync timestamp shows when the board last refreshed. A partial result means some items or Bots may still show the last available snapshot.

### Follow a delegation in Flow

![English Flow showing an Item, its starting conversation, a direct Item handoff, and a session handoff between Bots.](screenshots/flow.png)

1. Open **Flow** and pick an Item. The default is the most recently updated **In Progress** Item. When no Item is in progress, Flow opens the most recently updated Item of any status. Your selection stays in place during a refresh while the Item remains visible.
2. Follow the arrows from **Item** to **Starting conversation** and then to **Delegated conversations and work**. A re-delegation appears below its parent. On a narrow screen, read the diagram from top to bottom.
3. Select a conversation or worker to see the available summary or recorded result. Select **Open Item details** to inspect an associated Item, including a question if one is available.

The Item picker follows the board filters. Flow follows Orca's recorded session links from the selected Item's starting chat through each handoff, including chats that never created an Item of their own. It follows both same-Bot handoffs and handoffs between Bots. A return to an already drawn session is marked as a shared connection.

Direct Item links and Dispatch links stay with the Item they name. An explicit origin in a handoff, such as `Source Item: #42` or `Source Item UID: <uid>`, can also identify the source Item. Item numbers are scoped to the sending Bot. A handoff recorded only between sessions is labelled **Linked through session**. When two Items share their starting chat, that session branch can appear on both graphs. On supported owner connections Flow can also discover workers from Orca's recorded launch events. The local CLI discovers session links from recent orchestration mail.

**Show possible handoffs** is optional. When a recorded opening handoff names its sending conversation and there is exactly one recently updated in-progress Item for that Bot, the graph can suggest an Item match. The suggestion stays labelled and is hidden by default.

### Answer a Needs You Item

![English Item inspector with two radio options and the Submit Reply button enabled.](screenshots/reply.png)

1. In Deck, choose **Needs You** and open the Item. You can also reach the Item from Flow.
2. Read the prompt, select one option, then choose **Submit Reply**. Selecting a radio option prepares the reply. The button submits it.
3. Wait for the confirmation. The Item's status and counts update when the app reads the result. If the app reports an unknown result, refresh and check Orca for the reply before trying again.

The submit control appears for supported single-choice prompts on a connection that allows owner replies. A multi-question prompt or a read-only connection can still show useful context. Open Orca for questions that the companion cannot submit. **Submit Reply** answers the question. **Change Status**, when available, updates the Item's status separately.

## Choose a connection

| Client and mode | Where Orca is paired | What you can do |
| --- | --- | --- |
| Desktop or Android, **Remote Orca** | Pair the app to the Orca runtime using a runtime pairing link. The connection can use Tailscale or a supported private LAN address. | Read Items and Flow. Reply and change status where Orca grants the owner operations. |
| Android, **USB Bridge** with **Local Orca** | The Ubuntu host reads its own local Orca session. The phone uses the cable. | Read Items and Flow. |
| Android, **USB Bridge** with **Orca Replies** | Pair the Ubuntu bridge to Orca once. The phone connects to the bridge with its USB token. | Read Items and Flow, and submit supported replies. |
| **Web** | The browser signs in to Activity Deck. An administrator pairs the web server to Orca through a web owner account. | Viewers can read. Owner writes require server opt-in and compatible Orca capabilities. |
| **Demo** | No Orca connection is needed. | Explore Deck, Flow and replies with synthetic Items. |

### Pair Desktop or Android over Tailscale or LAN

![English desktop connection setup with an empty Orca Pairing Link field, an optional endpoint override, and the Connect Server button.](screenshots/remote-pairing.png)

1. On the machine running Orca, enable remote access and reach it from your client over Tailscale or a private LAN. If the client is on the same machine, use a same-computer link where Orca offers one.
2. In Orca, open **Settings → Remote Orca Servers → New Link**. Choose a **Connection address** reachable by the client, select **Generate Access Link**, and copy the link shown under **Pair another Orca client**. On a Linux host with an active Orca runtime, the CLI can issue the link for you. The address below is an example.

   ```sh
   tailscale ip -4
   orca-ide pair --address 100.64.1.20:6768
   ```

3. Open Activity Deck. From Demo, open the menu and choose **Remote Orca** (shown as **Open Remote Orca** in some desktop windows). Paste the full `orca://pair?code=…` link into **Orca Pairing Link**. Generate a runtime link for Activity Deck even if you have already paired Orca Mobile with its QR code.
4. If the link names a loopback or LAN address your client cannot reach, enter the reachable `host:port` in **Endpoint Override**. On Android Remote, use a private address or a Tailscale address or MagicDNS name. Keep the original pairing link in its own field.
5. Choose **Connect Server**. Close and reopen the same app installation to reuse its saved credential where device storage is available. Use **Menu → Disconnect** to remove the saved connection and pair a different runtime.

Treat the runtime pairing link as a credential. Keep it out of chat logs and screenshots. Linux desktop needs an available system keyring to store an encrypted pairing across launches. [Orca remote servers](https://orca.dev/docs/remote-servers)

### Use a USB cable on Android

![English Android USB Bridge connection form showing the host loopback port and an empty token field.](screenshots/android-usb.png)

With USB, the phone reaches the Ubuntu bridge over the data cable. The phone can use this route with its Wi-Fi and mobile data off. To reply, the Ubuntu bridge still needs access to Orca and an owner pairing of its own.

1. Install the Ubuntu USB bridge DEB and the Android APK. On the phone, enable USB debugging, connect a data-capable cable and approve the Ubuntu host when Android prompts you.
2. On Ubuntu, open **Orca Activity Deck USB Bridge**, choose your phone and select **Local Orca** for same-host reads. For a connection check with synthetic Items, choose **Demo**.
3. On the phone, open **Menu → USB Bridge**. Use port `18765` unless the host uses a different configured port. Enter the bridge token when one is configured, then choose **Connect USB Bridge**.

For **owner replies**, first issue a runtime pairing link from Orca. In the Ubuntu launcher, open the owner reply setup, paste the link and copy the token it displays. Start the bridge in owner reply mode, connect the phone from the launcher, and enter that token in the Android USB form. The SSH commands below perform the same setup. Keep the token private.

#### Operate the Ubuntu bridge over SSH

Run these commands as the same Ubuntu user who runs the desktop launcher. Both interfaces control the same user service and selected USB device.

```sh
orca-usb-bridge devices
orca-usb-bridge connect --mode live
orca-usb-bridge status
```

To set up and use owner replies over SSH, run the following commands. Paste the runtime link when prompted by the first command. The second command starts the owner bridge. The third shows the token to enter on the phone if you need it again.

```sh
orca-usb-bridge setup-owner
orca-usb-bridge connect --mode owner
orca-usb-bridge owner-token
```

If more than one authorized phone is connected, use the serial shown by `devices`, as in `orca-usb-bridge connect PHONE_SERIAL --mode owner`. The bridge restores forwarding for that phone when the cable returns while the service is running. Closing the Ubuntu launcher leaves the service running. Use `orca-usb-bridge disconnect` to stop the bridge and remove its forwarding rule.

### Open the web app by IP or hostname

1. Extract the web archive on the host, install Node.js 24 or later and follow the archive's README to create a web user and TLS certificate. The included sample starts a local demo at `https://127.0.0.1:8443`.
2. For access from another device, configure `ORCA_WEB_HOST` and `ORCA_WEB_PORT` for the interface you intend to use. Set `ORCA_WEB_TLS_CERT` and `ORCA_WEB_TLS_KEY` to a certificate and key for that IP or hostname. Clients must trust the certificate. With Tailscale HTTPS, use the MagicDNS name covered by the certificate.
3. To read live Items, set `ORCA_WEB_MODE=remote` and `ORCA_WEB_PAIRING_FILE` to a private, persistent path. Start the server from the extracted bundle.

   ```sh
   node --env-file=.env server.cjs
   ```

4. Open the Activity Deck HTTPS address in the browser, sign in as the web **owner** and paste an Orca runtime pairing link. Generate the link for an address reachable from the **web server**. After the server is paired, viewers sign in with their web account to read the board.
5. To enable supported owner replies and status changes, opt in with `ORCA_WEB_ENABLE_WRITES=1` on the server and restart it. Viewer accounts still have read access.

For a browser, `https://100.64.1.20:8443` might be the **Activity Deck web address**, and `100.64.1.30:6768` might be the **Orca runtime address**. They serve different roles even if both run on the same machine. [Tailscale HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates) · [Web bundle setup](apps/web/deploy/README.md)

## Troubleshoot

| Symptom | What to check |
| --- | --- |
| The app rejects a bare IP or the pairing link expires | Generate a fresh Orca runtime link and paste the entire link. Use **Endpoint Override** for a different reachable address. Check Tailscale or LAN reachability and the Orca listening port. |
| Desktop asks to pair after relaunch | Launch the same installed app or profile. On Linux, verify that the desktop keyring or Secret Service is available and unlocked. |
| The Android USB board is empty or the cable reconnects without data | On Ubuntu, run `orca-usb-bridge devices` and `orca-usb-bridge status`. Check that Android authorized the host, the correct phone is selected, and the port and token match. If the bridge is stopped, reconnect with the desired mode. |
| The browser shows a certificate warning | Use the hostname or IP actually covered by the certificate and install the trusted CA on the client if needed. |
| An Item shows a question but no submit control | Check the connection mode and role, and whether Orca exposes a supported single-choice prompt. For Android USB, choose **Orca Replies** on the host. For Web, use an owner account and verify that server writes are enabled. |
| Flow shows an Item and its starting conversation but no branch | Orca may have no recorded delegation for that Item in the current data. Open the related Item in Orca to inspect its conversation and worker records. |

## Build from source

Use Node.js 24 from the repository root.

```sh
npm ci
npm test
npm run build
npm run dev
```

`npm run dev` launches the desktop app from source. The repository's GitHub Actions workflows cover Android, desktop packages, the Ubuntu USB bridge, and the web bundle. See [Releases](https://github.com/cassiopeiaym/orca-activity-deck/releases) for verified installers and checksums.

## License

Orca Activity Deck is available under the [MIT License](LICENSE). Bundled third-party code retains its original notices.
