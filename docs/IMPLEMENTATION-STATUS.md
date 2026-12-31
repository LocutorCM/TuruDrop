# TuruDrop implementation status

## Implemented in the repository
- Android UI shell based on the supplied Android HTML.
- macOS Electron UI shell based on the supplied macOS HTML.
- WebRTC data-channel transfer engine with 48 KiB chunks, backpressure, per-chunk SHA-256 checks, a 2 GiB per-file guard, and buffering for ICE candidates that arrive before the remote description.
- Receiver adapters: Electron streams received chunks to `~/Downloads/TuruDrop`; Android uses the Capacitor Filesystem plugin when available.
- WebSocket signaling service that maintains online ID-to-connection mappings in memory and forwards WebRTC negotiation/transfer metadata only.
- HTTP health endpoint at `/health`.
- Render Blueprint (`render.yaml`) and Dockerfile.
- Separate GitHub Actions workflows for Android debug APK and Intel macOS DMG.

## Not complete / not verified
- **Signaling deployment:** no real Render service hostname has been provided or verified. Both app configuration files intentionally keep `TURUDROP_SIGNAL_URL` empty.
- **TuruDrop ID:** must be tested between a real Android device and the Mac after deployment. STUN is configured; TURN credentials are not.
- **Permanent ID ownership:** current signaling registration is ephemeral and held in server memory. It is not an authenticated permanent account registry.
- **Nearby/offline:** native Android NSD and macOS Bonjour discovery plus direct local transport still need implementation.
- Android large-file streaming, low-storage handling, and background behavior require device testing.
- No signed Android release or signed macOS distribution has been produced.

## Deploy signaling
1. Open the [TuruDrop Render Blueprint](https://dashboard.render.com/blueprint/new?repo=https://github.com/LocutorCM/TuruDrop), sign in, and connect GitHub if prompted.
2. Render reads `render.yaml` and creates the `turudrop-signaling` web service.
3. Open `https://YOUR-SERVICE.onrender.com/health`. Confirm `ok: true` and `fileStorage: false`.
4. Use `wss://YOUR-SERVICE.onrender.com` as the WebSocket URL.
5. Set that exact URL in `apps/android/www/config.js` and `apps/macos/renderer/config.js`, then rebuild both apps.

The signaling service must never receive file bytes. File contents travel over the encrypted WebRTC data channel. If the recipient is offline, no file is queued or stored.

## Build artifacts
GitHub Actions uploads:
- `TuruDrop-Android-debug`: debug APK artifact.
- `TuruDrop-macOS-Intel`: Intel DMG artifact.

A successful workflow means the app compiled; it does not prove that discovery or transfer works on devices.
