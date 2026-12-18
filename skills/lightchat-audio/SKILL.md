---
name: lightchat-audio
description: >
  Use when working with the audio pipeline: WASAPI, ASIO, Opus, DTX,
  DeepFilterNet 3, RNNoise, AEC3, AGC, HPF, VAD, or any audio I/O code.
  Triggers on: cpal, WASAPI, ASIO, opus, DTX, DFN3, DeepFilterNet, RNNoise,
  AEC3, AGC, high-pass, VAD, voice activity, audio buffer, sample rate.
---

# Audio Pipeline — LightChat Rules

## Pipeline order (strict)
Mic → HPF(80Hz) → AEC3 → AGC → DFN3 → Opus encode → DTX → send
Never reorder. AEC3 must come before DFN3 (echo must be removed before
noise suppression, otherwise DFN3 treats echo as "voice").

## Sample rate
- Always 48 kHz, 16-bit, mono.
- If the mic driver reports 44.1 kHz, resample to 48 kHz with `samplerate` crate.
- Never process at 16 kHz (DFN3 needs 48 kHz for full quality).

## WASAPI (Windows)
- Use Exclusive mode for output (lowest latency, 5–10 ms).
- Use Shared mode for input (exclusive mic input blocks other apps).
- Buffer size: 5 ms (240 samples at 48 kHz) for output, 20 ms (960) for input.
- If WASAPI Exclusive fails (device in use by game), fallback to Shared.
- Use `wasapi-rs` or `cpal` with `HostError` handling.

## Opus encoding
- Bitrate: 24 kbps (speech mode).
- Frame size: 20 ms (960 samples).
- `application: OpusApplication::Audio` (not Video, not VoIP).
- DTX: enabled. When VAD detects silence, send nothing (0 bytes).
- FEC: disabled (we have LiveKit's own retransmission).

## VAD (Voice Activity Detection)
- Use WebRTC VAD (or `webrtc-vad` crate).
- Aggressiveness: 2 (moderate).
- If VAD = silent for > 500 ms → DTX kicks in → 0 CPU for noise suppression.
- If VAD = voice → full pipeline active.

## DeepFilterNet 3
- Model file: `dfnet3.onnx` (~12 MB), load once at startup, keep in memory.
- Inference: 20 ms frames, ~0.86 ms per frame on modern CPU.
- RAM: ~12 MB for model weights.
- NEVER run DFN3 on the audio I/O thread. Run on a dedicated thread with
  `ThreadPriority::RealTime` and a lock-free ring buffer (SPSC, 8 frames deep).

## Fallback logic
- if cpu_usage > 95% for 3s: disable DFN3 → enable RNNoise (0.7% CPU, 10 ms latency)
- if cpu_usage > 80% for 3s: DFN3 → RNNoise
- if cpu_usage drops below 70% for 10s: RNNoise → DFN3 (re-enable)
- if mic muted (DTX active): skip all noise suppression (0 CPU)

## Compression (post-DFN3, pre-Opus)
- 2–3 dB soft-knee compressor, ratio 2:1, threshold -20 dBFS.
- Makes voice sound "fuller" without clipping.
- Cost: ~0.01 ms per frame. Negligible.

## High-pass filter
- 80 Hz, 2nd order Butterworth.
- Removes: fan noise, room rumble, desk thumps.
- Cost: ~0.001 ms per frame. Negligible.

## AEC3 (WebRTC)
- Use `webrtc-aec3` crate or compile WebRTC AEC3 as a static lib.
- Reference signal: the system audio output (what the user hears).
- On Windows: capture via WASAPI Loopback on the output device.
- Latency compensation: auto-detect (AEC3 does this), max 40 ms.

## AGC (Auto Gain Control)
- Target level: -3 dBFS.
- Attack: 5 ms, Release: 100 ms.
- Max gain: +12 dB (don't amplify noise too much).

## Thread priority
- Audio I/O thread (WASAPI/ASIO callback): REALTIME
- Audio processing thread (DFN3, AEC3): REALTIME
- Opus encode thread: ABOVE_NORMAL
- Everything else: BELOW_NORMAL

## Testing
- Unit test each filter in isolation with a known noise file.
- Integration test: record → pipeline → compare PESQ score > 4.0.
- Benchmark: `cargo bench` on the full pipeline, target < 5 ms total latency.   