# LightChat

Client desktop per chat e chiamate vocali, realizzato con Tauri 2, Rust, React e LiveKit. Il server locale si avvia con Docker Compose.

## Da dove iniziare

- [Installazione e avvio su Windows](docs/SETUP_WINDOWS.md)
- [Consegna completa per un’altra AI](docs/AI_HANDOFF.md)
- [Note di integrazione del client](client/INTEGRAZIONE.md)
- [Regole di lavoro](AGENTS.md)

## Struttura

| Percorso | Contenuto |
| --- | --- |
| `client/frontend/` | Interfaccia React e Vite |
| `client/src-tauri/` | Applicazione Rust e configurazione Tauri |
| `server/` | Docker Compose e configurazione LiveKit |
| `skills/` | Istruzioni di progetto per le AI |
| `docs/` | Avvio e consegna del progetto |

## Avvio rapido

Su Windows installa prima gli strumenti indicati nella [guida](docs/SETUP_WINDOWS.md). Da PowerShell, nella cartella clonata:

```powershell
docker compose -f server/docker-compose.yml up -d
npm.cmd --prefix client/frontend ci
cd client
cargo tauri dev
```

Il client è configurato per LiveKit su `localhost:7880`. Per provare chat e voce apri due istanze sullo stesso PC con nomi diversi. La guida spiega come creare l’eseguibile autonomo.

## Stato

Il client integra chat e voce tramite LiveKit, con dati dell’interfaccia salvati localmente. La prova completa con due client richiede Docker in esecuzione e dispositivi audio funzionanti. Condivisione schermo, inviti e controllo del volume individuale richiedono ancora lavoro. Consulta la [consegna](docs/AI_HANDOFF.md) per priorità e verifiche.
