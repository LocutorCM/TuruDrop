# TuruDrop macOS LAN receiver

The macOS app starts a local HTTP receiver on port 47831 and advertises it through Bonjour as _turudrop._tcp. The renderer discovers Android peers, displays only real discovered services, and sends file bodies directly over the LAN. Incoming uploads wait for an explicit accept/reject decision in the existing modal and are saved under ~/Downloads/TuruDrop.

For a first test, connect the Mac and Android device to the same private Wi-Fi network, open TuruDrop on both, allow macOS Local Network access if prompted, wait for the peer to appear, then send a small file in each direction. The local transfer is independent of the Render signaling service and does not store file data in the cloud. Maximum file size: 2 GiB.

This is a first LAN test build. Verify on physical devices before using with important files; Android currently saves into the app-specific TuruDrop downloads folder.
