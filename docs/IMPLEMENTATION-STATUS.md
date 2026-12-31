# TuruDrop implementation status

Updated: 2026-12-30

## Implemented in the repository

- Android Capacitor application and macOS Electron application.
- Shared WebRTC transfer engine for TuruDrop ID and TuruDrop Cercano.
- File bytes travel through an ordered WebRTC DataChannel protected by DTLS. Signaling carries SDP, ICE candidates, and transfer metadata only.
- 48 KiB chunks, DataChannel backpressure, SHA-256 verification per chunk, 2 GiB per-file guard, receiver approval, and buffering for early ICE candidates.
- Nearby discovery through Android NSD, macOS Bonjour, and Bluetooth LE detection.
- Nearby-only signaling endpoints on Android port 47832 and macOS port 47831.
- macOS streams received chunks to a native file sink; Android uses the Capacitor Filesystem receiver adapter.
- Sender-side completion now waits for a receiver acknowledgment after the destination file has been finalized. File-write and integrity errors are sent back to the sender.
- Signaling server supports a `/ice-servers` endpoint. When `TURN_URLS` and `TURN_SHARED_SECRET` are configured, it generates one-hour coturn REST-style credentials and supplies TURN relay settings to both peers.

## Important limitations and security qualifications

- The six-digit code is derived from DTLS fingerprints and must be compared manually on both devices before accepting. The app does not enforce that comparison at protocol level.
- TuruDrop ID ownership remains ephemeral and unauthenticated. IDs are connection handles, not verified permanent accounts.
- TURN support is implemented but **not active until a TURN provider and its environment variables are configured on Render**. Without them, clients use STUN only and restrictive NAT/firewall networks may fail.
- No cloud file storage or offline delivery queue is implemented. The recipient must be online.
- The 2 GiB maximum is a software guard, not a guarantee that every device has enough storage or memory.
- Bluetooth LE is detection-only; file contents still transfer over Wi-Fi/WebRTC.

## Remaining work before production readiness

1. Install the newest APK and Intel DMG on physical devices and test Android-to-Mac and Mac-to-Android.
2. Test TuruDrop ID between separate networks and verify the Render WSS registration.
3. Provision a TURN provider, set `TURN_URLS` and `TURN_SHARED_SECRET` in Render, then test networks that block direct peer connections.
4. Test file integrity, accept/reject, disconnects, storage limits, and Android background behavior.
5. Add authenticated ownership/pairing for TuruDrop IDs.
6. Enforce the DTLS fingerprint comparison before accepting files.
7. Prepare signed release builds after functional and security tests pass.

## Render verification

Configured endpoint: `wss://turudrop-signaling.onrender.com`

Health URL: `https://turudrop-signaling.onrender.com/health`. A configured URL is not proof that the deployment is running; verify its response and test registration from the actual apps.

## Build status

Latest CI runs must be checked in GitHub Actions. A successful build proves compilation only; it does not prove that nearby discovery, Internet signaling, or file delivery works on physical devices.
