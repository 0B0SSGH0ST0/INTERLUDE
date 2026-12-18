# LightChat — AGENTS.md

## Stack
Rust + Tauri 2 + LiveKit (Docker) + DeepFilterNet 3 + Opus + H.264 HW

## Commands
- Build: `cargo build --release`
- Run dev: `cargo tauri dev`
- Test: `cargo test`
- Test single: `cargo test -- audio::dfn3`
- Lint: `cargo clippy -- -D warnings`
- Docker server: `docker compose -f server/docker-compose.yml up -d`
- Docker server logs: `docker compose -f server/docker-compose.yml logs -f livekit`

## Architecture
- `client/src/audio/` — pipeline: HPF → AEC3 → AGC → DFN3 → Opus
- `client/src/video/` — screen capture, H.264 HW encode, simulcast
- `client/src/net/` — LiveKit SDK, WebSocket
- `client/src/ui/` — componenti UI (Tauri webview, no Electron)
- `server/` — LiveKit + Redis + Postgres (Docker)
- `shared/proto/` — tipi condivisi

## Rules (MUST)
- RAM target: < 80 MB attivo. Se un cambio supera il target, spiega perché.
- CPU target: < 5% in call. Profila con `cargo bench` prima/dopo.
- NO `unwrap()` in production code. Usa `?` o `match`.
- NO dipendenze a pagamento. Solo MIT / Apache 2.0 / BSD.
- NO Electron, Chromium, o webview pesante.
- NO iniezione nel processo del gioco.
- Thread priority: BELOW_NORMAL (tranne audio I/O = REALTIME).
- Ogni nuovo modulo: test unitari con `#[cfg(test)]`.
- Se un crate piccolo (< 500 righe) risolve il problema, usalo invece di riscrivere.

## Boundaries
- NEVER: modificare `server/livekit.yaml` senza chiedere (config crittografia)
- NEVER: aggiungere dipendenze senza spiegare perché
- ASK FIRST: modifiche a `shared/proto/` (impatta client + server)
- ASK FIRST: modifiche al docker-compose (porta, volume)

## Performance constraints
- Audio pipeline: < 5% di un core in condizioni normali
- Noise suppression fallback: CPU > 80% → RNNoise; CPU > 95% → bypass
- Video: se VRAM > 90% → fallback VP8 software 720p
- Se finestra coperta → stop decode video

## Git
- Commit: `feat:`, `fix:`, `perf:`, `refactor:` + breve descrizione
- Branch: `feat/name`, `fix/name`
- Mai `--force push`, mai `--no-verify`   