# Installazione su Windows

Questa guida parte da un PC Windows senza una copia del progetto. Il repository è privato, quindi l’account GitHub usato per clonarlo deve avere accesso.

## 1. Installa gli strumenti

1. Installa Git per Windows e accedi a GitHub quando richiesto.
2. Installa Rust tramite rustup, usando la toolchain stabile MSVC.
3. Installa Visual Studio Build Tools con il carico di lavoro **Sviluppo di applicazioni desktop con C++** e il Windows SDK.
4. Installa Node.js 22.12 o successivo e il relativo npm.
5. Installa Docker Desktop con supporto WSL 2. La virtualizzazione deve essere attiva nel firmware del PC. Avvia Docker Desktop e attendi che il motore sia pronto.
6. Assicurati che Microsoft Edge WebView2 Runtime sia installato.

Apri una nuova finestra PowerShell e verifica che gli strumenti rispondano.

```powershell
git --version
rustc --version
cargo --version
node --version
npm.cmd --version
docker version
docker compose version
```

Se `docker version` mostra solo il client e segnala che manca il motore, avvia Docker Desktop e riprova dopo che è pronto.

## 2. Scarica il progetto

```powershell
cd $HOME\Desktop
git clone https://github.com/0B0SSGH0ST0/LightChat.git
cd LightChat
git status
```

Se GitHub nega l’accesso, verifica di usare un account autorizzato al repository privato. Se la cartella esiste già, aprila e usa `git pull` dopo aver controllato `git status`.

## 3. Avvia il server locale

Dalla radice del progetto:

```powershell
docker compose -f server/docker-compose.yml up -d
docker compose -f server/docker-compose.yml ps
docker compose -f server/docker-compose.yml logs --tail 100 livekit
```

Il primo avvio può richiedere il download delle immagini. Per fermare i servizi senza cancellare i volumi:

```powershell
docker compose -f server/docker-compose.yml down
```

## 4. Avvia il client

Installa la CLI Tauri 2 una volta se `cargo tauri` non è disponibile.

```powershell
cargo install tauri-cli --version "^2" --locked
```

Da `LightChat`:

```powershell
npm.cmd --prefix client/frontend ci
cd client
cargo tauri dev
```

Il primo avvio Rust può richiedere diversi minuti. Per un eseguibile autonomo utile a due istanze, dalla cartella `client`:

```powershell
npm.cmd --prefix frontend run build
cd src-tauri
cargo build --locked --features tauri/custom-protocol
```

L’eseguibile è `client\src-tauri\target\debug\lightchat.exe` rispetto alla radice. Per la versione ottimizzata aggiungi `--release` al comando di build e cerca in `target\release\`.

## 5. Verifica

Da `client` esegui:

```powershell
npm.cmd --prefix frontend run check
npm.cmd --prefix frontend run build
cd src-tauri
cargo check --locked
cargo test --locked
```

Con il server attivo, apri due copie dell’eseguibile debug. Imposta nomi diversi, entra nel canale `general`, invia messaggi in entrambe le direzioni e unisciti allo stesso canale vocale. Usa cuffie per evitare eco. Controlla mute, deafen e uscita dalla chiamata. Il sistema operativo deve consentire l’uso del microfono.

## Problemi comuni

- **Pipe Docker mancante** — verifica che Docker Desktop sia aperto e che `docker version` mostri anche il server.
- **Connessione a localhost rifiutata** — controlla `docker compose -f server/docker-compose.yml ps` e i log di LiveKit dalla radice.
- **Comando non trovato** — riapri PowerShell dopo l’installazione degli strumenti.
- **Errore durante la compilazione nativa** — verifica Build Tools C++ e Windows SDK, poi conserva il primo errore completo.
- **Nessun audio** — verifica il microfono predefinito e i permessi di Windows, poi prova con cuffie e due utenti nello stesso canale.

L’indirizzo attuale è `localhost`. La prova da due PC diversi richiede ulteriore configurazione e verifica del collegamento di rete.
