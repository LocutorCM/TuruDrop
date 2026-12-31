# TuruDrop

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://dashboard.render.com/blueprint/new?repo=https://github.com/LocutorCM/TuruDrop)

TuruDrop is a cross-platform file-transfer application for Android and macOS.

## Transfer modes
- **TuruDrop Cercano:** direct transfer on the same local Wi-Fi network. Native discovery and transport are still being implemented; the UI must not pretend that a nearby transfer succeeded.
- **TuruDrop ID:** direct WebRTC data-channel transfer over the internet using the signaling service in `server/`.
- Maximum file size: **2 GB per file**.
- No cloud file storage or offline delivery queue.

## Security and transfer behavior
- WebRTC data channels use DTLS encryption.
- Signaling forwards connection negotiation and transfer metadata only; it does not accept file uploads or persist file content.
- Files are sent in bounded chunks with backpressure and per-chunk SHA-256 checks.
- The receiver can accept or reject an incoming transfer.
- A transfer cannot be delivered while the recipient is offline.
- STUN is configured. A TURN relay can be added as an optional fallback for restrictive NAT/firewall networks.
- **Important:** the current signaling service keeps online ID mappings in memory. It is not yet a permanent account/ID registry. Treat IDs as connection handles, not verified identities, until an authenticated persistent registration system is added.

## Repository layout
- `apps/android`: Android Capacitor wrapper.
- `apps/macos`: macOS Electron wrapper (Intel build target).
- `web`: shared UI and transfer engine.
- `server`: lightweight WebSocket signaling service; no file upload endpoint or file persistence.
- `.github/workflows`: Android APK, Intel macOS DMG, and signaling-server checks.

## Deploy the signaling service on Render
The repository includes `render.yaml`. To deploy it:
1. Open the [TuruDrop Blueprint in Render](https://dashboard.render.com/blueprint/new?repo=https://github.com/LocutorCM/TuruDrop) and sign in.
2. Connect GitHub if asked. Keep branch `main` and Blueprint path `render.yaml`. Review and deploy the `turudrop-signaling` web service.
3. Wait for the deployment to finish. Open the service URL followed by `/health`; it should return JSON with `"ok":true` and `"fileStorage":false`.
4. Copy the service hostname and change `https://` to `wss://` for the WebSocket endpoint.
5. Set `window.TURUDROP_SIGNAL_URL` to that WSS endpoint in both:
   - `apps/android/www/config.js`
   - `apps/macos/renderer/config.js`
6. Commit the configuration and rebuild both apps.

Do not put a guessed or placeholder hostname in either app. The real WSS URL only exists after Render has created the service.

## Current implementation status
- Android APK and Intel macOS DMG workflows have produced successful build artifacts in prior runs; that proves compilation only, not end-to-end transfer.
- Signaling server and Render Blueprint are present in the repository, but the service still needs to be deployed and its actual WSS URL configured.
- TuruDrop ID still needs cross-device testing after deployment. TURN is not configured.
- TuruDrop Cercano still needs native Android NSD and macOS Bonjour discovery plus local transport.
- Android 2 GB streaming and app-background behavior still require real-device testing.
- Release signing and distribution are not configured.
