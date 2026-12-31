# TuruDrop

TuruDrop is a cross-platform file-transfer application for Android and macOS.

- **TuruDrop Cercano:** discover nearby devices and transfer over the same Wi-Fi without Internet.
- **TuruDrop ID:** connect devices on different networks using WebRTC and a signaling service.
- Maximum intended size: **2 GB per file**.
- File contents are not stored in the cloud. Offline delivery is not supported.

## Transfer and security

Both modes use a WebRTC DataChannel protected by DTLS for file contents. Nearby uses local HTTP endpoints only to exchange SDP, ICE candidates, and transfer metadata; the local HTTP endpoints do not accept file bodies.

The sender now waits for an explicit receiver confirmation after the destination file has been finalized. The receiver reports invalid chunks, integrity failures, and file-write failures back to the sender instead of silently treating the transfer as complete. Chunks are SHA-256 checked.

Both devices display a six-digit comparison code derived from their DTLS fingerprints. Users should compare the codes out-of-band before accepting a transfer. This is a manual safety check, not cryptographic enforcement.

## TuruDrop ID and network traversal

Configured WSS endpoint:

wss://turudrop-signaling.onrender.com

The signaling service forwards negotiation and metadata only; it does not receive or store file contents. IDs are temporary in-memory connection handles, not authenticated permanent accounts. The recipient must be online.

The server now exposes `/ice-servers` and can issue one-hour TURN credentials when a TURN provider is configured. To enable relay fallback on Render, configure both environment variables on the signaling service:

- `TURN_URLS`: comma-separated TURN URLs supplied by your TURN provider (for example, `turn:host:3478?transport=udp,turns:host:5349?transport=tcp`).
- `TURN_SHARED_SECRET`: the provider's shared secret for coturn REST-style time-limited credentials.

Without those environment variables, clients continue to use public STUN only. The endpoint support does not mean a TURN relay is already provisioned.

Health endpoint:

https://turudrop-signaling.onrender.com/health

[Open the TuruDrop Render Blueprint](https://dashboard.render.com/blueprint/new?repo=https://github.com/LocutorCM/TuruDrop).

## Build and testing status

A successful CI build proves compilation only. It does not prove discovery, signaling, or real device-to-device transfer. Physical Android and Mac testing is still required, including both directions, Wi-Fi-only mode, file integrity, receiver rejection, disconnects, and large files.
