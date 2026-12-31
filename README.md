# TuruDrop

TuruDrop is a cross-platform file-transfer application for Android and macOS. It has two intended modes:

- **TuruDrop Cercano:** direct transfer on the same Wi-Fi network, without Internet.
- **TuruDrop ID:** direct transfer between different networks using WebRTC and a signaling service.

Maximum intended file size: **2 GB per file**. TuruDrop does not store files in the cloud and does not queue files for offline delivery.

## Security status

- TuruDrop ID sends file data over a WebRTC data channel protected by DTLS. The signaling service forwards connection negotiation and transfer metadata only.
- **TuruDrop Cercano currently uses direct HTTP upload on the local network. It is not encrypted and does not yet meet the end-to-end encryption requirement. Do not use it for confidential files.** Replacing it with a local WebRTC/DTLS data channel is still required.
- The signaling server keeps online ID mappings in memory. IDs are temporary connection handles, not authenticated or permanently owned identities.
- STUN is configured. TURN is not configured; some restrictive networks will require a TURN service and valid credentials.
- A recipient must be online. There is no cloud storage or offline queue.

## Render signaling service

The apps are configured to use:

`wss://turudrop-signaling.onrender.com`

The health endpoint is:

`https://turudrop-signaling.onrender.com/health`

The URL being configured does not prove that the service is currently healthy. Verify that the health endpoint returns `ok: true` and `fileStorage: false`, then test registration and transfer from real devices.

To deploy or manage the service, use the [TuruDrop Render Blueprint](https://dashboard.render.com/blueprint/new?repo=https://github.com/LocutorCM/TuruDrop). The repository contains `render.yaml`.

## Builds

The following GitHub Actions workflows completed successfully:

- [Android debug APK](https://github.com/LocutorCM/TuruDrop/actions/runs/52881006059) — artifact: `TuruDrop-Android-debug`.
- [macOS Intel DMG](https://github.com/LocutorCM/TuruDrop/actions/runs/52881122462) — artifact: `TuruDrop-macOS-Intel`.

A successful build proves compilation only. It does not prove that LAN discovery, Render signaling, or device-to-device transfer works.

## Remaining work

See [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md) for the exact implementation gaps and test requirements.
