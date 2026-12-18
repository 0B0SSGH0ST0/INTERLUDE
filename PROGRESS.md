# LightChat — Progress Log

## Stato attuale
- Milestone: M1 (in corso)
- Ultimo commit: initial structure + skills + M1 scaffold

## Fatto (NON rifare)
- [x] Struttura repo creata
- [x] AGENTS.md + .gitignore
- [x] 4 skill custom (livekit, audio, docker, performance)
- [x] docker-compose.yml + livekit.yaml
- [x] Cargo.toml + scaffold client

## Da fare (prossimo)
- [ ] LiveKit server avviato e testato
- [ ] Auth con JWT (token 24h)
- [ ] Voice call 1:1 (Opus, VAD, DTX)
- [ ] Messaggistica testuale (canali, server)
- [ ] UI base: sidebar server + canali testuali

## Decisioni prese (con motivazione)
- Tauri 2 invece di Slint → webview già disponibile, meno code da scrivere
- DeepFilterNet 3 invece di Krisp → open source, 48kHz, 45dB
- H.264 HW invece di AV1 → CPU 10x meno, sufficiente per 4K
- Oracle Free Tier → €0, 24GB RAM, basta per 100 utenti

## Errori già fatti (NON ripetere)
- (aggiungere man mano)   