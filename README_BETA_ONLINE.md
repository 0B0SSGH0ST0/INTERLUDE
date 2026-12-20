# INTERLUDE beta online per due tester

Questa guida usa LiveKit Cloud per audio/video in tempo reale e l'API di INTERLUDE
con PostgreSQL per server, canali, messaggi, thread, reazioni e inviti. I dati
restano sul database anche quando entrambi i client sono chiusi. Non avviare
servizi a pagamento senza averne prima verificato costi e limiti nel proprio
account.

## 1. Cosa procurarsi

- Un account LiveKit Cloud e un progetto con URL WebSocket, API key e API
  secret. Le chiavi restano sul server e non vanno inserite nell'app o inviate
  all'amico.
- Un VPS Linux con Docker, un IP pubblico e un dominio (per esempio
  `chat.example.it`), oppure un servizio equivalente che possa eseguire il
  container API.
- PostgreSQL persistente. Per la prova a due tester si può usare un container
  PostgreSQL con volume e backup; un database gestito è preferibile per
  affidabilità, ma ha un costo separato.
- HTTPS per l'API (Caddy o un reverse proxy gestito con certificato TLS).
- Windows 10/11 sui due PC. Non sono richiesti Rust, Node.js o Visual Studio
  sul PC che installa il prodotto; WebView2 viene verificato/installato dal
  bundle Tauri.

Per una prova da Milano a Monza non configurare port forwarding sul router di
casa: entrambi i client si collegano all'endpoint LiveKit Cloud e all'API
pubblica HTTPS.

## 2. Costi e limiti

- LiveKit Cloud ha piani/quote e possibili tariffe a consumo: controllare il
  [listino LiveKit](https://livekit.io/pricing) e i limiti aggiornati prima di creare il progetto o abilitare un
  piano a pagamento. Nessun servizio Cloud è stato attivato da questa modifica.
- Per il VPS, i piani base condivisi pubblicizzati partono indicativamente da
  circa **€5,49/mese + IVA** (controllare il [listino Hetzner Cloud](https://www.hetzner.com/cloud/));
  disponibilità, prezzo e risorse cambiano per
  provider e regione. Dominio, backup e PostgreSQL gestito possono aggiungere
  costi.
- L'API usa un singolo codice condiviso da tutti i tester; non è un sistema di
  account, ruoli o multi-tenant e non è una configurazione adatta a un lancio
  pubblico. Il codice viene salvato nelle impostazioni locali dell'app.
- Non esporre PostgreSQL su Internet. Aprire al pubblico solo HTTPS e seguire
  le porte/media richieste dal dashboard LiveKit Cloud.

## 3. Avviare PostgreSQL e l'API

I comandi seguenti sono Bash e vanno eseguiti nel terminale SSH del VPS dopo
avere installato Docker. Creano un database con volume persistente e un
container API. Sostituire tutti i valori di esempio, usare password uniche e
conservare il codice condiviso in un gestore sicuro.

Generare credenziali casuali (il codice condiviso non scade, quindi conservarlo):

```bash
export LC_ACCESS_CODE="$(openssl rand -hex 32)"
export PG_PASSWORD="$(openssl rand -hex 24)"
```

Creare la rete e PostgreSQL (la directory dei dati è nel volume Docker):

```bash
docker network create lightchat-online
docker run -d --name lightchat-db --restart unless-stopped \
  --network lightchat-online \
  -e POSTGRES_DB=lightchat -e POSTGRES_USER=lightchat \
  -e "POSTGRES_PASSWORD=${PG_PASSWORD}" \
  -v lightchat-pgdata:/var/lib/postgresql/data \
  postgres:16-alpine
```

Clonare il repository e, dalla sua root, costruire e avviare l'API:

```bash
git clone https://github.com/0B0SSGH0ST0/LightChat.git
cd LightChat
docker build -f server/api/Dockerfile -t lightchat-api:beta .
docker run -d --name lightchat-api --restart unless-stopped \
  --network lightchat-online \
  -p 127.0.0.1:8080:8080 \
  -e BIND=0.0.0.0:8080 \
  -e "DATABASE_URL=postgres://lightchat:${PG_PASSWORD}@lightchat-db:5432/lightchat" \
  -e "LIGHTCHAT_ACCESS_CODE=${LC_ACCESS_CODE}" \
  -e LIVEKIT_URL='wss://INSERIRE_ENDPOINT_LIVEKIT_CLOUD' \
  -e LIVEKIT_API_KEY='INSERIRE_API_KEY' \
  -e LIVEKIT_API_SECRET='INSERIRE_API_SECRET' \
  lightchat-api:beta
```

La migrazione SQL viene eseguita all'avvio dell'API. Il binding Docker è
intenzionalmente limitato a `127.0.0.1`: pubblicare l'API soltanto attraverso
un reverse proxy TLS. Per Caddy installato direttamente sul VPS:

```text
chat.example.it {
    reverse_proxy 127.0.0.1:8080
}
```

Puntare il record DNS `A` del dominio all'IP VPS e verificare
`https://chat.example.it/healthz`. `DATABASE_URL` può puntare a PostgreSQL
gestito; tenere la password URL-encoded e abilitare TLS secondo le istruzioni
del provider. Eseguire backup regolari del database/volume e provarne anche il
ripristino.

## 4. Collegare i due client a LiveKit Cloud

1. Nel dashboard LiveKit Cloud creare il progetto e copiare URL, API key e
   API secret nelle variabili del container API. L'URL deve essere `wss://`.
2. Ricostruire/riavviare il container API dopo aver impostato le variabili:

   ```bash
   docker restart lightchat-api
   docker logs --tail 100 lightchat-api
   ```

3. Installare INTERLUDE su ciascun PC, aprire **Impostazioni → Connessione**,
   compilare l'indirizzo API (es. `https://chat.example.it`) e lo stesso codice
   di accesso generato sul VPS, quindi selezionare **Applica archivio online**.
   Lasciare vuoto l'indirizzo LiveKit personalizzato: in modalità online il
   broker API fornisce l'endpoint e un token LiveKit a scadenza.
4. Lo stato **Archivio sincronizzato** indica che l'API è raggiungibile. Un
   messaggio viene salvato nel database prima del broadcast LiveKit; se il
   broadcast fallisce, il client può riprovare la sincronizzazione.

Server e canali creati in modalità locale non vengono importati
automaticamente nell'archivio online. Non riutilizzare una cache locale come
fonte autorevole: una volta collegati entrambi i tester, creare o aggiornare i
dati nel workspace online.

## 5. Generare l'eseguibile e l'installer Windows

Da un prompt **x64 Native Tools** di Visual Studio sul PC di build:

```bat
cd /d "C:\Users\colom\Documents\Progetto predefinito\LightChat"
cd /d client\src-tauri
set CARGO_TARGET_DIR=C:\lctarget
set "NSISDIR=C:\Program Files (x86)\NSIS"
set "PATH=%PATH%;%NSISDIR%"
set "CI=true"
cargo build --release --locked --features tauri/custom-protocol
cargo tauri build --ci --bundles nsis --features tauri/custom-protocol -- --locked
```

L'eseguibile viene generato come `C:\lctarget\release\interlude.exe`.
L'installer Tauri NSIS è generato sotto
`C:\lctarget\release\bundle\nsis\` con un nome simile a
`INTERLUDE_0.1.0_x64-setup.exe`. Copiare l'installer e l'app portatile nella
cartella `releases`:

```powershell
$installer = Get-ChildItem 'C:\lctarget\release\bundle\nsis' -Filter '*setup.exe' |
  Select-Object -First 1
Copy-Item $installer.FullName '.\releases\INTERLUDE-Setup.exe' -Force
Copy-Item 'C:\lctarget\release\interlude.exe' '.\releases\interlude-windows-x64.exe' -Force
```

La creazione richiede la toolchain
Rust/Node e NSIS **solo sul PC di build**; il computer destinatario non necessita
di strumenti di sviluppo. L'installer include il frontend prodotto da Vite e
il bootstrapper WebView2, che può scaricare il runtime se non è già presente.

Condividere con l'amico l'installer e il codice di accesso tramite un canale
privato; non inviare API secret LiveKit o credenziali PostgreSQL.

### Variante facoltativa Inno Setup

Per ottenere l’installer NSIS della build corrente, scarica l’artefatto `INTERLUDE-Windows-x64` dall’ultima esecuzione riuscita di **Windows desktop build** nella scheda Actions di GitHub. Per compilare una variante locale facoltativa, il repository include `installer/LightChat.iss`.
Dopo aver installato Inno Setup 6 sul PC di build, eseguire dalla root del
repository in PowerShell:

```powershell
$root = (Get-Location).Path
Set-Location "$root\client\frontend"
npm ci
npm run build
Set-Location "$root\client\src-tauri"
cargo build --release --locked --features tauri/custom-protocol
Invoke-WebRequest -Uri "https://go.microsoft.com/fwlink/p/?LinkId=2124703" `
  -OutFile ".\target\release\MicrosoftEdgeWebView2Setup.exe"
Set-Location $root
$iscc = (Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source
if (-not $iscc) { $iscc = "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" }
& $iscc ".\installer\LightChat.iss"
if ($LASTEXITCODE -ne 0) { throw "Compilazione Inno Setup non riuscita" }
Copy-Item ".\client\src-tauri\target\release\bundle\inno\INTERLUDE-Inno-Setup.exe" `
  ".\releases\INTERLUDE-Inno-Setup.exe" -Force
```

Il pacchetto contiene `interlude.exe` (frontend Tauri incorporato) e il
bootstrapper WebView2 firmato Microsoft. L'installer non è firmato dal progetto:
Windows SmartScreen potrebbe mostrare un avviso al primo download.

## 6. Prima chiamata e invito

1. Entrambi installano INTERLUDE, impostano API URL e codice condiviso.
2. Il primo crea un server; crea/verifica almeno un canale testuale e uno
   vocale. Gli identificativi sono UUID stabili e server con lo stesso nome
   restano distinti.
3. Dal menu del server apre **Invita persone**, copia e invia il link all'amico.
4. L'amico apre il link; entra nel server/canale indicato e può selezionare
   l'altro canale vocale. Entrambi autorizzano l'accesso a microfono e rete.
5. Provare prima mute/deafen, poi avviare e fermare la condivisione schermo.
   Un utente condivide alla volta per la prova iniziale; le anteprime remote
   sono JPEG, non il flusso video nativo, e hanno qualità/CPU/banda limitate.
6. Chiudere entrambe le app, riaprirle e verificare server, messaggi, reazioni
   e risposte. Il backend conserva al massimo 100.000 messaggi per canale;
   l'interfaccia carica fino agli ultimi 300.
7. Per una conversazione privata, aprire **Nuova chat privata**, inserire un
   nome visualizzato e inviare l'invito generato direttamente al proprio
   amico. L'invito è monouso: solo i due client che possiedono le rispettive
   credenziali casuali possono leggere o scrivere nella stanza; il codice
   condiviso del server da solo non dà accesso alle chat private. Non
   pubblicare l'invito o copiare i dati locali dell'app: le credenziali private
   sono conservate sul dispositivo e non esiste ancora un recupero account se
   si cancella la cache o si cambia PC.

## 7. Errori comuni

| Sintomo | Controllo |
|---|---|
| «Configura sia l'indirizzo API sia il codice» | Inserire entrambi i campi; il codice deve avere almeno 32 caratteri. |
| API non raggiungibile / stato archivio offline | Controllare DNS, HTTPS/Caddy, container `lightchat-api`, `/healthz` e firewall del VPS. |
| HTTP non consentito | Usare `https://` in pubblico; HTTP è accettato solo su localhost per sviluppo. |
| Token LiveKit rifiutato | Verificare LIVEKIT_URL, API key/secret e che appartengano allo stesso progetto Cloud. |
| Chat funziona ma audio/video no | Controllare URL Cloud, permessi firewall/rete, mic/casse e porte richieste dal dashboard LiveKit; eseguire la verifica dal pannello Cloud. |
| Nessun server dopo il cambio a online | Il workspace online parte separato dalla cache locale; creare il server nella modalità online o usare un nuovo invito. |
| Storia non recuperata | Verificare che entrambi usino lo stesso API URL e codice; verificare il volume/backup PostgreSQL e i log API. |
| Installer non avvia la finestra | Installare/aggiornare il runtime Microsoft Edge WebView2 e controllare l'antivirus; il runtime può richiedere Internet al primo avvio. |

## 8. Modalità locale

Per tornare allo sviluppo locale, svuotare entrambi i campi dell'archivio
online e lasciare LiveKit URL vuoto. Avviare il LiveKit locale con
`docker compose -f server/docker-compose.yml up -d`. La modalità locale usa il
token di sviluppo incorporato nel progetto, è solo per test e non va esposta a
Internet. Le porte e i volumi del compose esistente non sono stati modificati.

## Verifiche ancora necessarie

Questa configurazione non prova da sola la disponibilità dell'account Cloud,
il funzionamento di NAT/media su due reti reali o il ripristino di un backup.
Prima di distribuire ai tester completare una chiamata reale da due PC su reti
diverse e una prova di chiusura/riapertura dopo aver riavviato l'API.
