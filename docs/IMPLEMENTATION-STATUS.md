# TuruDrop implementation status

Updated: 2026-12-30

## Implemented in the repository

- Android Capacitor application and macOS Electron application, retaining the supplied interfaces.
- Shared WebRTC transfer engine for TuruDrop ID and TuruDrop Cercano.
- File bytes are sent through an ordered WebRTC DataChannel, protected in transit by DTLS. The signaling paths carry SDP, ICE candidates, and transfer metadata only.
- 48 KiB chunks, DataChannel backpressure, SHA-256 verification per chunk, a 2 GiB per-file guard, receiver approval, and buffering for early ICE candidates.
- Nearby discovery through Android NSD and macOS Bonjour.
- Nearby-only signaling endpoints on each device: Android port 47832 and macOS port 47831. The endpoints accept bounded signaling messages and poll queues; the old plaintext /upload endpoint is disabled (Android returns HTTP 410 and macOS no longer implements it).
- macOS receives WebRTC chunks through a native streaming file sink. Android uses the Capacitor Filesystem receiver adapter when available.
- WebSocket signaling service and Render Blueprint. The signaling server forwards negotiation and metadata only; it does not receive or store file contents.
- TuruDrop ID endpoint is configured in both apps as wss://turudrop-signaling.onrender.com.

## Important security qualification

- **File contents on both paths use WebRTC DTLS encryption.** Nearby uses HTTP only for local SDP/ICE/metadata signaling; no file bytes are sent through that HTTP endpoint.
- Local signaling is not yet authenticated with a trusted device identity or a verified short authentication string. DTLS encrypts the data channel, but an active attacker able to impersonate or manipulate local signaling could attempt a man-in-the-middle attack. Do not treat Nearby as fully authenticated end-to-end security until device identity/pairing verification is implemented.
- TuruDrop ID signaling is protected by WSS to Render, but ID ownership is ephemeral and unauthenticated. IDs are connection handles, not permanent verified accounts.
- STUN is configured. TURN is not configured; restrictive NAT/firewall networks may fail until a TURN relay and credentials are provided.
- No cloud file storage or offline delivery queue is implemented. The recipient must be online.
- The 2 GiB limit is a software guard, not a guarantee that every device has enough storage or memory.

## Remaining work before production readiness

1. Build and test the new LAN WebRTC signaling path on physical Android and Mac devices in both directions.
2. Add authenticated peer identity/pairing (for example, compare a short authentication string derived from the DTLS fingerprints before accepting a file).
3. Verify the Render health endpoint and WSS registration from the actual apps.
4. Configure TURN and credentials for restrictive networks.
5. Test file integrity, accept/reject, 2 GiB transfers, disconnects, storage limits, and Android background behavior on physical devices.
6. Add authenticated ownership for TuruDrop IDs.
7. Prepare signed release builds after functional and security tests pass.

## Render verification

Configured endpoint: wss://turudrop-signaling.onrender.com

Health URL: https://turudrop-signaling.onrender.com/health. It has not been independently confirmed as healthy in this status update. A configured URL is not proof that the Render deployment is running.

## Build status

Earlier successful builds:
- [Android debug APK](https://github.com/LocutorCM/TuruDrop/actions/runs/52881006059)
- [Intel macOS DMG](https://github.com/LocutorCM/TuruDrop/actions/runs/52881122462)

Those builds predate the latest LAN WebRTC changes. New builds and physical-device tests are required. A successful build proves compilation only; it does not prove that discovery, signaling, or transfer works.
