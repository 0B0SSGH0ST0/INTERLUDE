# INTERLUDE

INTERLUDE è un client desktop Windows per chat e chiamate vocali, realizzato con Tauri 2, Rust, React e LiveKit. L’API con PostgreSQL conserva i dati condivisi nella modalità online.

Il centro impostazioni include tema scuro/chiaro, colore principale personalizzabile e preferenze locali persistenti. Il ripristino delle impostazioni non elimina profilo, server o messaggi.

## Download Windows

- [Scarica l’eseguibile portatile](releases/interlude-windows-x64.exe)
- [Hash e requisiti](releases/README.md)

L’installer aggiornato viene generato dalla workflow GitHub Actions **Windows desktop build**. Apri la scheda [Actions](https://github.com/0B0SSGH0ST0/LightChat/actions), seleziona l’ultima esecuzione riuscita e scarica l’artefatto `INTERLUDE-Windows-x64`. L’eseguibile portatile qui sopra è già disponibile nel repository.

## Guide

- [Installazione e avvio su Windows](docs/SETUP_WINDOWS.md)
- [Configurazione della beta online](README_BETA_ONLINE.md)
- [Consegna e attività rimanenti](docs/AI_HANDOFF.md)
- [Regole di lavoro](AGENTS.md)

## Struttura

| Percorso | Contenuto |
| --- | --- |
| `client/frontend/` | Interfaccia React e Vite |
| `client/src-tauri/` | Client Rust e configurazione Tauri |
| `server/api/` | API e migrazioni PostgreSQL |
| `server/` | Servizi locali Docker |
| `installer/` | Ricetta Inno Setup |
| `releases/` | Eseguibili e installer distribuiti |

## Avvio locale su Windows

Dalla radice del progetto, con Docker Desktop attivo e gli strumenti indicati nella guida Windows

```powershell
docker compose -f server/docker-compose.yml up -d
npm.cmd --prefix client/frontend ci
Set-Location client
cargo tauri dev
```

Per usare due PC su reti diverse, segui la guida della beta online. In locale la connessione predefinita usa `localhost`, che indica il PC su cui gira il client.

## Verifiche

```powershell
npm.cmd --prefix client/frontend run check
npm.cmd --prefix client/frontend test
npm.cmd --prefix client/frontend run build
Set-Location client/src-tauri
cargo check --locked
cargo test --locked
Set-Location ../..
cargo test --locked --manifest-path server/api/Cargo.toml
```

La prova completa richiede due client reali con microfono, audio e condivisione schermo. L’anteprima schermo remota è limitata a 5 FPS. Le opzioni 15/30/60 FPS impostano il limite richiesto alla cattura.
