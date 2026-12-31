# TuruDrop

TuruDrop is a cross-platform file-transfer application for Android and macOS.

## Transfer modes
- **Nearby:** direct transfer on the same local network.
- **TuruDrop ID:** direct WebRTC data-channel transfer over the internet using a small signaling service. The signaling service handles discovery and connection negotiation only; it does not store transferred files.
- Maximum file size: **2 GB per file**.

## Security and transfer behavior
- WebRTC data channels use DTLS encryption.
- Files are sent in bounded chunks with backpressure rather than loaded entirely into memory.
- SHA-256 integrity verification is performed after transfer.
- The receiver can accept or reject an incoming transfer.
- A transfer cannot be delivered while the recipient is offline because TuruDrop has no cloud file storage.
- STUN is used for connection establishment. A TURN relay can be configured as an optional fallback; relayed traffic is not stored.

## Repository layout
- `apps/android`: Android Capacitor wrapper.
- `apps/macos`: macOS Electron wrapper (Intel build target).
- `web`: shared UI and transfer engine.
- `server`: lightweight WebSocket signaling server; no file-upload endpoints or file persistence.
- `.github/workflows`: Android APK and macOS DMG build workflows.

## Development status
The original Android and macOS HTML interfaces are retained as the UI references. Production-ready builds require installing dependencies and running the CI workflows. The signaling server must be deployed to a reachable HTTPS/WSS endpoint and configured in each app before TuruDrop ID can connect across the internet.
