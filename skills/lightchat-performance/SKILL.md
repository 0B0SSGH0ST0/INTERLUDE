---
name: lightchat-performance
description: >
  Use when adding any new feature, dependency, or code path. Acts as a
  performance gate: blocks changes that exceed RAM/CPU budgets.
  Triggers on: new dependency, new crate, new thread, new allocation,
  new GPU usage, new network call, profiling, benchmark, memory.
---

# Performance Budget — LightChat Rules

## Hard targets (BLOCK if exceeded)
- Idle (no call): RAM < 30 MB, CPU < 0.5% single core, < 2% total 8-core
- Voice call (1 person): RAM < 50 MB, CPU < 3% single core, < 5% total
- Voice + screen share up to 1080p/60 (opt-in): RAM < 80 MB, CPU < 5% single core, < 10% total
- Voice + 4K/60 screen share (future; not supported by current capture): RAM < 120 MB, CPU < 8% single core, < 15% total

## Current screen-share ceiling
- Capture is capped at 1920 px on the long edge and 1080 px high.
- Users can request 15, 30, or 60 FPS; this is an encoder/capture ceiling, not a measured guarantee.
- The remote UI preview remains JPEG at up to 1280 px and 5 FPS.
- Keep 30 FPS as the default. Profile CPU, RAM, and network use on real Windows hardware before claiming the 60 FPS budget is met.

## Rules
1. Before adding a dependency: estimate its RAM cost. If > 5 MB, justify. If > 20 MB, ASK.
2. Before adding a thread: specify priority and why. Max 4 threads total.
3. Before using GPU: only for H.264 HW encode/decode. Never for UI rendering.
4. Before allocating: if > 1 MB, use pre-allocated buffer or arena.
5. Before a network call: must be async (tokio), never blocking.
6. Video decode: if window occluded/minimized → STOP decoding.
7. VRAM check: if GPU VRAM > 90% used → fallback to VP8 software 720p.

## Profiling commands
- RAM: Task Manager (Windows) / htop (Linux)
- CPU: `cargo bench --bench audio_pipeline`
- Memory: `valgrind --tool=massif` (Linux) / VS Diagnostic Tools (Windows)
- Latency: `cargo bench --bench audio_latency` (target < 15 ms)

## If a change exceeds budget
- DO NOT merge.
- Propose an alternative (smaller buffer, lower resolution, async instead of sync).
- If no alternative exists, explain the trade-off and ask the user.   