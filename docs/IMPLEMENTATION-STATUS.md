# TuruDrop implementation status

## Added to the repository
- Android UI shell based on the supplied Android HTML.
- macOS Electron UI shell based on the supplied macOS HTML.
- WebRTC data-channel transfer engine with 48 KiB chunks, per-chunk SHA-256 checks, and a 2 GiB per-file guard.
- Streaming receiver adapters: Electron writes incoming chunks to `~/Downloads/TuruDrop`; Android uses the Capacitor Filesystem plugin when its native bridge is available.
- WebSocket signaling server that keeps only online ID-to-connection mappings in memory and exposes no file upload or download endpoint.
- Separate GitHub Actions workflows for Android debug APK and Intel macOS DMG.

## Not complete yet
- Nearby/offline transfer: native local-network discovery and direct local socket transport still need implementation. The current local-send button intentionally reports that this module is pending instead of faking a transfer.
- TuruDrop ID cannot connect until the signaling service is deployed and its WSS address is entered in both `config.js` files.
- TURN credentials are not included. STUN is configured; some NAT/firewall combinations will require a TURN relay.
- Android native file bridge and 2 GiB transfer behavior still require device testing, including low-storage and app-background cases.
- No signed/release APK or DMG has been produced or validated yet.

## Configure TuruDrop ID
1. Deploy the `server/` service using `render.yaml` or the included `Dockerfile`.
2. Use the service's secure WebSocket address (`wss://...`).
3. Set `window.TURUDROP_SIGNAL_URL` in:
   - `apps/android/www/config.js`
   - `apps/macos/renderer/config.js`
4. Rebuild both applications.

The signaling server stores no file content. If the recipient is offline, a transfer cannot be delivered or queued because TuruDrop has no cloud file storage.

## Build outputs
GitHub Actions uploads:
- `TuruDrop-Android-debug`: debug APK artifact.
- `TuruDrop-macOS-Intel`: Intel DMG artifact.

The Android APK is a debug build and is not a Play Store release. The macOS DMG is unsigned.
