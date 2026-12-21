# INTERLUDE — regole di sviluppo

## Stack

Rust, Tauri 2, React, Vite, LiveKit, PostgreSQL e Docker.

## Commands

- Frontend: `npm.cmd --prefix client/frontend ci`, poi `npm.cmd --prefix client/frontend run check`, `npm.cmd --prefix client/frontend test` e `npm.cmd --prefix client/frontend run build`.
- Client Rust: dalla cartella `client/src-tauri`, `cargo check --locked` e `cargo test --locked`.
- Build Windows: dalla cartella `client`, `cargo tauri build --ci --bundles nsis -- --locked`.
- API: dalla radice, `cargo test --locked --manifest-path server/api/Cargo.toml`.
- Servizi locali: creare `server/.env` da `server/.env.example`, poi usare `docker compose --env-file server/.env -f server/docker-compose.yml up -d`.

## Architecture

- `client/frontend/src/features/lightchat/` contiene l’interfaccia React e lo stato.
- `client/src-tauri/src/audio/`, `video/` e `net/` gestiscono audio, schermo e LiveKit.
- `client/src-tauri/src/chat.rs`, `directory.rs` e `protocol.rs` gestiscono chat e struttura dei workspace.
- `client/src-tauri/src/cloud.rs` comunica con l’API in modalità online.
- `server/api/` contiene l’API e le migrazioni PostgreSQL.
- `server/` contiene anche i servizi locali Docker.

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
