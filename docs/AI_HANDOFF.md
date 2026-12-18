# Consegna per l’AI che prosegue LightChat

## Obiettivo

Continua LightChat partendo dal codice presente in questo repository. È un client desktop Windows per chat testuale e chiamate vocali, con Rust, Tauri 2, React e LiveKit. L’utente vuole un’app utilizzabile e desidera completare le funzioni mancanti mantenendo l’interfaccia integrata.

Il repository privato è [0B0SSGH0ST0/LightChat](https://github.com/0B0SSGH0ST0/LightChat). Serve un account GitHub con accesso. Parti dall’ultimo commit disponibile su `main` e leggi anche `AGENTS.md` prima di modificare file.

## Prima sessione su un PC nuovo

1. Segui [SETUP_WINDOWS.md](SETUP_WINDOWS.md) per installare gli strumenti, clonare il repository e avviare i servizi.
2. Esegui `git status` e `git log -1 --oneline`. Conserva eventuali modifiche locali già presenti.
3. Leggi `README.md`, `AGENTS.md`, `client/INTEGRAZIONE.md` e questo documento. Confronta le note con il codice attuale.
4. Esegui le verifiche di base riportate sotto. Registra gli errori effettivi e riproducili prima di correggerli.
5. Avvia due istanze sullo stesso PC per verificare chat e voce. Se mancano Docker, microfono o accesso al PC Windows, indica quali prove restano da eseguire.

## Mappa del codice

- `client/frontend/src/features/lightchat/` contiene l’interfaccia React integrata, lo stato e la logica della chat.
- `client/src-tauri/src/main.rs` espone i comandi Tauri. `net/mod.rs` gestisce le connessioni LiveKit, `audio/mod.rs` l’audio e `chat.rs` i messaggi.
- `client/src-tauri/Cargo.toml` e `Cargo.lock` definiscono le dipendenze Rust. Mantieni il lockfile coerente con le modifiche.
- `server/docker-compose.yml` avvia LiveKit, Redis e PostgreSQL. Leggi i limiti di modifica in `AGENTS.md` prima di intervenire sulla configurazione.
- `client/src/` contiene materiale precedente. Verifica gli effettivi punti di ingresso prima di modificarlo.

## Stato da verificare

Il client dispone di collegamenti per chat, voce, mute e deafen. Server e canali creati nell’interfaccia e la cronologia sono salvati localmente. Thread e reazioni sono locali. La connessione usa `localhost:7880`, quindi il percorso documentato è una prova sullo stesso PC. La condivisione schermo, gli inviti e il volume per partecipante richiedono implementazione. La selezione avanzata dei dispositivi nell’interfaccia richiede collegamento effettivo.

Nella sessione di preparazione sono passati il controllo TypeScript, la build frontend, `cargo check --locked`, `cargo test --locked` e una build debug con frontend incorporato. La build release e una chiamata reale fra due istanze restano da verificare. L’ultimo problema Docker segnalato riguardava il motore Desktop non avviato. Queste informazioni sono una base storica, da confermare sulla macchina corrente.

## Priorità di lavoro

### 1. Rendere affidabile il percorso esistente

- Avvia i servizi e prova due client con identità diverse nello stesso canale testuale e vocale.
- Verifica invio e ricezione in entrambe le direzioni, mute, deafen, uscita e rientro. Controlla che l’interfaccia mostri gli errori e che le risorse audio vengano rilasciate all’uscita.
- Prova l’avvio con server assente e la perdita di connessione. Evita pulsanti che mostrano uno stato connesso quando la connessione è fallita.
- Correggi i problemi riproducibili e aggiungi test unitari per la logica modificata.

### 2. Completare la chat condivisa

- Progetta la sincronizzazione di server, canali, messaggi, reazioni e thread fra client. Definisci identificatori stabili, ordine e gestione dei duplicati.
- Decidi come conservare e recuperare la cronologia dopo il riavvio. Verifica prima l’uso effettivo di PostgreSQL nel codice.
- Aggiungi indicatori di presenza e messaggi non letti dove utili. Prova il rientro di un client dopo una disconnessione.

### 3. Migliorare la voce

- Collega la selezione dei dispositivi audio e il volume individuale ai controlli reali, dove supportati.
- Valuta push-to-talk, gestione del cambio dispositivo e riconnessione. Verifica che mute e deafen abbiano effetto sulle tracce effettive.
- Misura RAM e CPU durante una chiamata e confronta i risultati con gli obiettivi di `AGENTS.md`. Riporta hardware e metodo di misura.

### 4. Funzioni successive

- Valuta condivisione schermo su Windows e inviti dopo aver stabilizzato chat e voce.
- Per l’uso su due PC, definisci come configurare l’indirizzo del server e verifica la connettività reale. L’indirizzo `localhost` identifica il PC su cui gira ciascun client.
- Mantieni coerenti i controlli dell’interfaccia con le funzionalità effettive. Segnala chiaramente le funzioni ancora indisponibili.

## Verifiche automatiche

Dalla radice del progetto in PowerShell:

```powershell
npm.cmd --prefix client/frontend ci
npm.cmd --prefix client/frontend run check
npm.cmd --prefix client/frontend run build
cd client/src-tauri
cargo check --locked
cargo test --locked
cargo build --locked --features tauri/custom-protocol
```

Per la build ottimizzata esegui anche `cargo build --locked --release --features tauri/custom-protocol`. Il primo avvio può richiedere tempo. Per la prova manuale usa `target/debug/lightchat.exe` dopo aver costruito il frontend.

## Regole di consegna

- Segui `AGENTS.md`, inclusi i limiti sulle modifiche alla configurazione del server e sulle nuove dipendenze. Spiega ogni dipendenza aggiunta.
- Lavora per cambiamenti piccoli e verificabili. Crea un branch `feat/...` o `fix/...` e usa messaggi di commit descrittivi.
- Non sovrascrivere modifiche locali altrui. Non includere file `.env`, cartelle `target`, `node_modules` o output di build nel commit.
- Prima di dichiarare completato un lavoro, esegui le verifiche pertinenti. Riporta comandi, risultati, prove manuali mancanti e limiti rimasti.
- Se non puoi accedere al repository o eseguire una prova, dichiaralo e continua con il lavoro indipendente possibile. Pubblica sul repository solo con l’autorizzazione dell’utente.

## Prompt da consegnare insieme al link

> Apri il repository LightChat indicato in questa guida. Leggi `AGENTS.md`, `README.md` e `docs/AI_HANDOFF.md`. Prepara l’ambiente seguendo `docs/SETUP_WINDOWS.md`, verifica lo stato reale e completa le priorità in ordine. Implementa e testa le funzioni mancanti senza ricreare il progetto. Al termine elenca modifiche, verifiche riuscite, prove ancora necessarie e istruzioni per avviare l’app.
