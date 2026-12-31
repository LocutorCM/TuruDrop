# TuruDrop implementation status

Updated: 2026-12-30

## Present in the repository

- Android Capacitor application and macOS Electron application, retaining the supplied interfaces.
- TuruDrop ID WebRTC engine: 48 KiB chunks, data-channel backpressure, per-chunk SHA-256 verification, 2 GiB per-file guard, receiver approval, and buffering for early ICE candidates.
- WebSocket signaling server. It forwards SDP, ICE, and transfer metadata only; it does not accept or store file contents.
- Render Blueprint and `/health` endpoint.
- TuruDrop ID endpoint is configured in both apps as `wss://turudrop-signaling.onrender.com`.
- Nearby discovery code: Android NSD and macOS Bonjour.
- Nearby transport code currently uses direct HTTP upload on the local network, with receiver approval and progress UI. **This transport is not encrypted and must not be used for confidential files. It does not yet meet the approved end-to-end encryption requirement.**
- Android debug APK and Intel macOS DMG workflows completed successfully:
  - [Android workflow](https://github.com/LocutorCM/TuruDrop/actions/runs/52881006059)
  - [macOS workflow](https://github.com/LocutorCM/TuruDrop/actions/runs/52881122462)

## Still required before calling TuruDrop ready

1. Replace the nearby HTTP upload path with a local WebRTC data channel (DTLS encrypted), using local-only signaling over the discovered LAN peers so Nearby continues to work without Internet.
2. Verify the Render service and WSS endpoint from the running apps. The URL is configured, but service health and actual device-to-device transfer have not been confirmed.
3. Configure a TURN service and credentials for restrictive NAT/firewall networks. STUN alone cannot guarantee connectivity.
4. Test Android-to-Mac and Mac-to-Android on the same Wi-Fi, then test TuruDrop ID across separate networks.
5. Test file integrity, receiver accept/reject, 2 GB handling, disconnects, storage limits, and Android background behavior on physical devices.
6. Add authenticated ID ownership before treating TuruDrop IDs as verified identities. Current registrations are temporary in-memory connection handles and can be claimed by whoever connects first.
7. Prepare signed release builds after functional tests pass.

## Security and storage guarantees

- TuruDrop ID file bytes are intended to travel over WebRTC's DTLS-protected data channel. The signaling server handles negotiation and metadata only.
- Nearby currently uses HTTP and is not encrypted; this is a known blocker.
- No cloud file storage or offline delivery queue is implemented.
- A recipient must be online to receive a transfer.
- The 2 GB limit is a software guard, not a guarantee that every device has enough storage or memory.

## Render verification

Configured endpoint: `wss://turudrop-signaling.onrender.com`

The health URL is `https://turudrop-signaling.onrender.com/health`. It has not been independently confirmed as healthy in this status update. A configured URL is not proof that the Render deployment is running.

## Build artifacts

The two successful workflows above upload:
- `TuruDrop-Android-debug`
- `TuruDrop-macOS-Intel`

A successful build proves compilation only. It does not prove network discovery, signaling, or end-to-end transfer.
