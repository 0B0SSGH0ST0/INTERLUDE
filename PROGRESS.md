# Stato di LightChat

## Presente nel repository

- Client desktop Tauri 2 con backend Rust e interfaccia React.
- Collegamenti per chat, voce, mute e deafen tramite LiveKit.
- Configurazione Docker Compose per LiveKit, Redis e PostgreSQL.
- Salvataggio locale di impostazioni, server, canali e cronologia del client.
- Istruzioni di avvio in [docs/SETUP_WINDOWS.md](docs/SETUP_WINDOWS.md).

## Verifiche

- Controllo TypeScript, build frontend, `cargo check --locked` e `cargo test --locked` riusciti nella sessione di preparazione.
- Build debug con frontend incorporato riuscita.
- Build release e prova audio reale con due client ancora da confermare.

## Prossimi passi

1. Verificare Docker Desktop e provare due client sullo stesso PC.
2. Completare sincronizzazione e persistenza condivisa di chat e canali.
3. Collegare dispositivi audio e volume individuale, verificare riconnessione e misurare le prestazioni.
4. Valutare inviti, uso su più PC e condivisione schermo.

La [consegna per l’AI](docs/AI_HANDOFF.md) contiene il piano e i criteri di verifica.
