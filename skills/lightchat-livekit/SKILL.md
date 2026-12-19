---
name: lightchat-livekit
description: >
  Use when working with LiveKit SDK (Rust), room lifecycle, track
  publish/subscribe, simulcast, dynacast, or the LiveKit server config.
  Triggers on: livekit, Room, RoomOptions, Track, LocalTrack, RemoteTrack,
  publishTrack, subscribeToTrack, simulcast, dynacast, SFU, room service.
---

# LiveKit — LightChat Rules

## Room lifecycle
- Always connect with `RoomOptions { adaptive_stream: true, dynacast: true }`.
- On disconnect: always call `room.disconnect()` before dropping the handle.
- Reconnect policy: exponential backoff, max 5 retries, then show "Reconnecting..." UI.
- Never create a new Room object on reconnect — reuse the same instance.

## Track publishing
- Audio: `AudioTrackOptions { dtx: true, noise_suppression: false }` (we do our own DFN3).
- Video (screen share): `VideoTrackOptions { simulcast: true, hardware_accel: true }`.
- Always set `track.set_simulcast_layers` based on available bandwidth.
- Current client capture is capped at 1920 px on the long edge / 1080p and offers 15/30/60 FPS ceilings; 60 FPS is not guaranteed by the source, encoder, or network.
- Do not describe 4K capture as supported until the client capture limit and hardware/network tests are updated.

The current remote UI preview is separate from the published LiveKit track: JPEG, max 1280 px wide, throttled to 5 FPS.

## Simulcast layers (screen share)
- Layer 0: 480p/15fps (small tile, >6 viewers)
- Layer 1: 720p/30fps (medium tile)
- Layer 2: 1080p/30fps (large tile)
- Layer 3: 1440p/60fps (full screen, single viewer)
- Layer 4: 2160p/60fps (4K, single viewer, good bandwidth)

## Dynacast
- If tile is < 200px wide: server sends only layer 0.
- If tile is 200–600px: layer 1.
- If tile is 600–1200px: layer 2.
- If tile is > 1200px or fullscreen: layer 3 or 4.
- This is automatic with `dynacast: true` — just make sure tile size is reported.

## Server config (livekit.yaml)
- `rtc.udp_port: 50000-50100`
- `rtc.tcp_port: 7881`
- `redis.address: redis://redis:6379`
- `keys:` — generate with `openssl rand -hex 20` for API key/secret.
- Never expose `7880` publicly without a reverse proxy (Caddy/Traefik).

## Error handling
- `RoomError::Disconnected` → trigger reconnect.
- `TrackError::NoEncoder` → fallback to VP8 software 720p.
- `NetworkQuality::Poor` → reduce simulcast to layer 1, show "Low quality" badge.
- Never `unwrap()` on LiveKit SDK calls — use `match` with user-facing error strings.   