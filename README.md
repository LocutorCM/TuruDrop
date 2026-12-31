# TuruDrop

TuruDrop is a cross-platform file-transfer application for Android and macOS.

- **TuruDrop Cercano:** discover nearby devices and transfer over the same Wi-Fi without Internet.
- **TuruDrop ID:** connect devices on different networks using WebRTC and a signaling service.
- Maximum intended size: **2 GB per file**.
- File contents are not stored in the cloud. Offline delivery is not supported.

## Transfer and security

Both modes use a WebRTC DataChannel protected by DTLS for file contents. Nearby uses local HTTP endpoints only to exchange SDP, ICE candidates, and transfer metadata; the previous plaintext HTTP file-upload route has been disabled. The signaling endpoints are Android port 47832 and macOS port 47831.

**Security qualification:** Nearby signaling is not yet authenticated to a trusted device identity or verified pairing code. DTLS encrypts file data in transit, but an active attacker who can spoof or manipulate local signaling may attempt a man-in-the-middle attack. Add and verify peer fingerprint pairing before treating Nearby as production-grade end-to-end security.

TuruDrop ID uses WSS signaling to Render. Current IDs are temporary in-memory connection handles, not authenticated permanent accounts. STUN is configured; TURN is not yet configured, so restrictive networks may fail. The recipient must be online.

## Render signaling

Configured WSS endpoint:

wss://turudrop-signaling.onrender.com

Health endpoint:

https://turudrop-signaling.onrender.com/health

A configured hostname does not prove the service is healthy. Confirm that the health endpoint returns ok: true and fileStorage: false, then test from both apps.

[Open the TuruDrop Render Blueprint](https://dashboard.render.com/blueprint/new?repo=https://github.com/LocutorCM/TuruDrop).

## Build and testing status

Earlier Android and Intel macOS builds succeeded, but those builds predate the latest LAN WebRTC implementation. New builds and physical-device testing are required.

See docs/IMPLEMENTATION-STATUS.md and apps/macos/LAN-TESTING.md for current limitations and test steps.
