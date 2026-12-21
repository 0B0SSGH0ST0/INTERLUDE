# INTERLUDE

INTERLUDE è un client desktop Windows per chat e chiamate vocali, realizzato con Tauri 2, Rust, React e LiveKit. L’API con PostgreSQL conserva i dati condivisi nella modalità online.

Il centro impostazioni include tema scuro/chiaro, colore principale personalizzabile e preferenze locali persistenti. Il ripristino delle impostazioni non elimina profilo, server o messaggi.

## Download Windows

L’eseguibile portatile precedente è stato tolto dalla distribuzione perché non corrisponde alla sorgente aggiornata. L’installer e l’eseguibile aggiornati vengono generati dalla workflow GitHub Actions **Windows desktop build**. Apri la scheda [Actions](https://github.com/0B0SSGH0ST0/INTERLUDE/actions), seleziona l’ultima esecuzione riuscita e scarica l’artefatto `INTERLUDE-Windows-x64`.

## Guide

- [Installazione e avvio su Windows](docs/SETUP_WINDOWS.md)
- [Configurazione della beta online](README_BETA_ONLINE.md)
- [Regole di lavoro](AGENTS.md)

## Struttura

| Percorso | Contenuto |
| --- | --- |
| `client/frontend/` | Interfaccia React e Vite |
| `client/src-tauri/` | Client Rust e configurazione Tauri |
| `server/api/` | API e migrazioni PostgreSQL |
| `server/` | Servizi locali Docker |
| `releases/` | Note sulla distribuzione Windows |

## Avvio locale su Windows

Dalla radice del progetto, con Docker Desktop attivo. Crea `server/.env` copiando `server/.env.example` e sostituisci tutti i segnaposto con valori casuali locali. Il file `.env` è ignorato da Git. Imposta le stesse chiavi LiveKit nell'ambiente del processo client solo per la connessione locale; la modalità online usa il broker API.

```powershell
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
docker compose --env-file server/.env -f server/docker-compose.yml up -d
npm.cmd --prefix client/frontend ci
$env:INTERLUDE_LIVEKIT_API_KEY = (Get-Content server/.env | Where-Object { $_ -match '^LIVEKIT_API_KEY=' }) -replace '^LIVEKIT_API_KEY=', ''
$env:INTERLUDE_LIVEKIT_API_SECRET = (Get-Content server/.env | Where-Object { $_ -match '^LIVEKIT_API_SECRET=' }) -replace '^LIVEKIT_API_SECRET=', ''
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
