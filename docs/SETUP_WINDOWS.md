# Installazione su Windows

Questa guida parte da un PC Windows senza una copia del progetto. Il repository è pubblico. L’eseguibile portatile è in `releases/`; l’installer generato dalla build corrente si scarica come artefatto `INTERLUDE-Windows-x64` dalla scheda Actions di GitHub, dopo un’esecuzione riuscita di **Windows desktop build**.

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

Se la cartella esiste già, aprila e usa `git pull` dopo aver controllato `git status`. Per avviare subito l’app senza installazione, usa `releases/interlude-windows-x64.exe` e assicurati che Microsoft Edge WebView2 Runtime sia presente.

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

Il primo avvio Rust può richiedere diversi minuti. Per avviare il client dagli strumenti di sviluppo, dalla cartella `client`:

```powershell
npm.cmd --prefix frontend run build
cd src-tauri
cargo build --locked --features tauri/custom-protocol
```

L’eseguibile è `client\src-tauri\target\debug\interlude.exe` rispetto alla radice. Per la versione ottimizzata aggiungi `--release` al comando di build e cerca in `target\release\`.

### Release e installer Windows

Per creare l’eseguibile ottimizzato e il bundle Tauri NSIS, dalla cartella `client`:

```powershell
cargo tauri build --ci --bundles nsis -- --locked
```

Se `webrtc-sys` fallisce perché mancano header nel pacchetto WebRTC predefinito, puoi impostare `LK_CUSTOM_WEBRTC` alla radice di un pacchetto Windows x64 compatibile, che contenga `include\` e `lib\webrtc.lib`, prima della build:

```powershell
$env:LK_CUSTOM_WEBRTC = 'C:\percorso\del\pacchetto\win-x64-release'
cargo tauri build --ci --bundles nsis -- --locked
```

La variabile vale per la sessione PowerShell corrente; non aggiungere al repository percorsi specifici del PC.

Per compilare una variante facoltativa `INTERLUDE-Inno-Setup.exe` con Inno Setup, installa Inno Setup dal [sito ufficiale](https://jrsoftware.org/inno-setup/downloads). Lo script usa `client\src-tauri\target\release\interlude.exe` e `MicrosoftEdgeWebView2Setup.exe` nella stessa cartella. Se il bootstrapper manca, scaricalo dalla [pagina ufficiale Microsoft WebView2](https://go.microsoft.com/fwlink/p/?LinkId=2124703), salvalo come `client\src-tauri\target\release\MicrosoftEdgeWebView2Setup.exe` e verifica la firma digitale Microsoft. Dalla cartella `client` compila lo script:

```powershell
$iscc = Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 7\ISCC.exe'
& $iscc ..\installer\LightChat.iss
```

L’installer Inno Setup viene creato in `client\src-tauri\target\release\bundle\inno\INTERLUDE-Inno-Setup.exe`. Inno Setup 7 segnala che l’uso commerciale richiede una licenza appropriata: verifica i termini prima di distribuire commercialmente.

## 5. Verifica

Da `client` esegui:

```powershell
npm.cmd --prefix frontend run check
npm.cmd --prefix frontend test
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

La connessione locale usa `localhost`. Per la prova su due PC su reti diverse segui [la guida della beta online](../README_BETA_ONLINE.md).
