# TuruDrop Nearby WebRTC test

The Mac starts a local signaling-only HTTP endpoint on port 47831 and advertises it through Bonjour as _turudrop._tcp. Android advertises through NSD and hosts its signaling-only endpoint on port 47832. These endpoints exchange SDP, ICE candidates, and transfer metadata; they do not accept file bodies. The previous plaintext /upload route is disabled.

File contents are transferred through the WebRTC DataChannel, protected by DTLS. The sender waits for the receiver to accept or reject the request in the existing modal. macOS writes received chunks to ~/Downloads/TuruDrop; Android uses the Capacitor Filesystem receiver adapter.

## Test steps

1. Build and install the newest Android APK and Intel macOS DMG from the same repository revision.
2. Connect both devices to the same private Wi-Fi network.
3. Open TuruDrop on both devices and allow local-network access on macOS.
4. Wait for the real device to appear in the Nearby list.
5. Send a small test file from Android to Mac; accept it on Mac.
6. Send another small test file from Mac to Android; accept it on Android.
7. Compare the received files byte-for-byte with the originals.
8. Repeat with Wi-Fi Internet access disabled on both devices to confirm Nearby does not depend on Render or Internet.

## Security and limitations

DTLS encrypts file bytes in transit. Local SDP/ICE signaling itself uses HTTP on the private LAN and does not yet authenticate the peer's identity using a verified fingerprint or pairing code. This leaves an active local-network man-in-the-middle risk; do not treat this as production-grade authenticated end-to-end security yet.

Physical-device tests are still required. Test disconnects, receiver rejection, duplicate names, low storage, Android background behavior, and large files before relying on the app. The 2 GiB maximum is a software guard, not a promise that every device can store a file of that size.
