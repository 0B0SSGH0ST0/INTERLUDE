# Audit tecnico beta Windows

Data: 21 dicembre 2026
Stato: audit e build completati; beta non ancora convalidata su Windows reale o tra due client.

## Provenienza e modifiche

- Repository: `0B0SSGH0ST0/LightChat` (progetto INTERLUDE).
- Commit di partenza: `4f439bfe1eb8556978ee74eab273ce5670b79c20`; coincideva con `main` remoto al controllo.
- Branch di lavoro: `feat/windows-beta-audit`.
- Build di consegna: commit di partenza più modifiche non committate; nessun push o release pubblicata.
- La copia preesistente [releases/interlude-windows-x64.exe](../releases/interlude-windows-x64.exe) non è stata modificata.
- La build nativa iniziale falliva perché gli header LiveKit finivano in un percorso superiore a 260 caratteri. Usare `CARGO_TARGET_DIR=C:\i` ha risolto il limite senza cambiare sorgenti o dipendenze.

## Esito per flusso

`Verificata` indica una verifica ripetibile del codice o dell'artefatto, non una prova end-to-end con utenti. `Parziale` indica che la verifica reale o di servizio manca.

| Flusso | Stato | Evidenza e limite |
|---|---|---|
| Avvio, spazi/canali, caricamento/vuoto/errore e retry | Parziale | Flussi UI e messaggi d'errore esaminati; nessun PostgreSQL/API attivo per provare caricamento e retry end-to-end. |
| Menu contestuale | Parziale | Il frontend intercetta `contextmenu` e impedisce il menu web standard; non è stata fatta una prova manuale dell'app su Windows. |
| Creazione, apertura e privacy DM | Parziale; difetto di autorizzazione corretto | I token per chat testuale e voce accettano rispettivamente l'identità membro e la variante `-voice`, legate alla credenziale personale owner/peer; test automatici contro identità non corrispondenti e impersonificazione. Database e accesso tra client non provati dal vivo. |
| Messaggi, cronologia, riconnessione, reazioni, thread, typing e aggiornamento tra client | Parziale | Codice e test automatici esaminati; non è stata eseguita una conversazione tra due PC o un test di riconnessione reale. |
| Join/leave vocale, microfono, dispositivi, mute/deafen/PTT e audio remoto | Parziale | Client Rust compila e i test passano; permessi, dispositivi e trasporto LiveKit non sono stati provati con un account/room reali. |
| Errori API/voce e istruzioni UI | Parziale; diagnostica migliorata | La UI distingue permesso microfono negato, invito/DM non autorizzato, 403, codice non valido, API irraggiungibile e API che risponde 5xx. Non è stato possibile provocare gli errori con servizi reali. |
| Log diagnostici | Implementati; raccolta su VM da collaudare | Client: file con rotazione in `%LOCALAPPDATA%\INTERLUDE\logs`; API: metodo allowlisted, route fissa, status, durata e request-id nei log Docker. Caddy: access log con rotazione; URI e header sono esclusi. La redazione va verificata coi canary durante il test a due PC. |
| Condivisione schermo, anteprima, stop e cleanup | Parziale; stop errato corretto | Un errore nello stop non viene più presentato come successo; mancano prova di permessi, acquisizione e cleanup su un desktop Windows reale. |
| Impostazioni | Parziale; reset corretto | Il ripristino riallinea anche la modalità gioco; errori di enumerazione/applicazione audio ora sono visibili. Non è stata verificata manualmente ogni impostazione visibile. |
| Modalità locale/online, URL e persistenza | Parziale | Codice e documentazione online esaminati; nessuna API live configurata. Credenziali/access code client-side sono salvati in `localStorage`. |
| Installer Windows | Artefatto verificato; installazione non provata | NSIS generato ed estratto; contiene `interlude.exe` e il bootstrapper WebView2. Installazione, collegamenti, aggiornamento, disinstallazione e SmartScreen non sono stati provati. |
| Sicurezza risorse/DM | Parziale | Controllo identity-to-credential per room DM corretto e testato. Le room normali usano un codice condiviso globale, senza ACL per membro/risorsa: chi lo possiede può accedere alle room normali. |
| RAM/CPU/audio/video | Non provata | Nessun profiling su una call. Il target RAM <80 MB e CPU <5% non è dimostrato; le stime annotate nel sorgente sono circa 80–120 MB. Non sono stati verificati fallback CPU/RNNoise, fallback VRAM/VP8 o stop del decode quando la finestra è coperta. |
| Hosting VM Mac | Istruzioni preparate, hosting non configurato | Consultare [HOSTING_MAC.md](./HOSTING_MAC.md). DNS, TLS, tunnel, API, database e backup sulla VM non sono stati configurati o provati. |

## Difetti riprodotti e correzioni

1. **Autorizzazione dell'identità DM** — `issue_token` verificava una credenziale DM, ma non che corrispondesse all'identità LiveKit richiesta. Questo consentiva di usare la propria credenziale dichiarando l'identità dell'altro partecipante. Corretto collegando identità owner/peer e hash della rispettiva credenziale, con test positivo per i due membri e negativo per entrambe le impersonificazioni. Durante la verifica del flusso è stato inoltre allineato il controllo alle due identità usate dal client: quella normale per la chat testuale e la variante `-voice` per la chiamata. File: [server/api/src/main.rs](../server/api/src/main.rs).
2. **Messaggi d'errore poco azionabili** — gli errori di permesso microfono, invito DM e accesso negato potevano non indicare cosa fare. Aggiunte istruzioni per impostazioni privacy Windows, invito corretto e accesso room. File: [logic.ts](../client/frontend/src/features/lightchat/logic.ts), [logic.test.mjs](../client/frontend/tests/logic.test.mjs).
3. **Reset impostazioni incompleto** — il ripristino non azzerava la modalità gioco. Corretto; inoltre gli errori di enumerazione/applicazione audio sono notificati e uno stop screenshare fallito non mostra più un falso successo. File: [store.tsx](../client/frontend/src/features/lightchat/store.tsx).
4. **Build Tauri non riproducibile dalla directory configurata** — i comandi `npm --prefix frontend` aggiungevano un secondo `frontend` alla directory corrente, cercando `client/frontend/frontend/package.json`. Corretto usando `npm run dev/build` in [tauri.conf.json](../client/src-tauri/tauri.conf.json); la build integrata ha poi superato il comando frontend.
5. **Bundle frontend sopra la soglia Vite** — estratti i dialoghi e condiviso il `ColorPicker` tra componenti. Il bundle principale finale è 486,61 kB (gzip 153,46 kB), sotto l'avviso Vite di 500 kB. File: [LightChatApp.tsx](../client/frontend/src/features/lightchat/LightChatApp.tsx), [Dialogs.tsx](../client/frontend/src/features/lightchat/components/Dialogs.tsx), [ServerOverview.tsx](../client/frontend/src/features/lightchat/components/ServerOverview.tsx), [ui.tsx](../client/frontend/src/features/lightchat/components/ui.tsx).
6. **Diagnostica persistente e risposta 502** — aggiunto un logger client con file da 5 MiB e quattro archivi, senza crate aggiuntivi; gli eventi LiveKit non serializzati e gli errori di rete grezzi non vengono persistiti. L'API scrive access log con request-id, metodo consentito, route predefinita, stato e durata, senza query o payload; gli errori interni restituiti al client sono generici. La guida Caddy elimina URI e header dai log. Il client mostra il request-id API quando il formato è valido. La UI spiega separatamente le risposte HTTP 500/502/503/504. File: [logging.rs](../client/src-tauri/src/logging.rs), [main.rs](../server/api/src/main.rs), [cloud.rs](../client/src-tauri/src/cloud.rs), [logic.ts](../client/frontend/src/features/lightchat/logic.ts).

Al momento dell'audit non era stato modificato [server/livekit.yaml](../server/livekit.yaml) e non erano state aggiunte dipendenze. Non è stata inserita o stampata alcuna credenziale privata.

## Verifiche automatiche e build

| Comando | Risultato |
|---|---|
| `npm.cmd ci --prefix client/frontend` | Passato; npm ha riportato 0 vulnerabilità. Presente un warning non bloccante nello script install di esbuild. |
| `npm.cmd --prefix client/frontend run check` | Passato. |
| `npm.cmd --prefix client/frontend test` | Passato; 14 test (inclusa la mappatura HTTP 502). |
| `npm.cmd --prefix client/frontend run build` | Passato; bundle principale 486,61 kB / gzip 153,46 kB, dialoghi 41,47 kB / gzip 11,76 kB. |
| `cargo test --locked --manifest-path server/api/Cargo.toml` | Passato; 21 test, compresi route, metodo allowlisted e autorizzazioni DM. Resta un warning `dead_code` nel protocollo condiviso. |
| `cargo fmt --check --manifest-path server/api/Cargo.toml` | Fallito per differenze di formattazione preesistenti in più file; non sono stati riformattati file estranei. |
| `cargo check --locked` e `cargo test --locked` da `client/src-tauri`, senza target corto | Falliti durante la compilazione C++ LiveKit: header mancanti perché i percorsi generati superavano 260 caratteri (es. `C1083`, `api/scoped_refptr.h`). Non è stato un errore di rete o del codice Rust. |
| Da PowerShell in `client/src-tauri`: `$env:CARGO_TARGET_DIR='C:\i'; cargo check --locked` | Passato; profilo dev completato in 9m21s; 5 warning Rust `dead_code`. |
| Da PowerShell in `client/src-tauri`: `$env:CARGO_TARGET_DIR='C:\i'; cargo test --locked` | Passato sul codice aggiornato; 104 test (44 + 60), zero fallimenti; warning Rust non bloccanti. |
| Da PowerShell in `client/src-tauri`: `$env:CARGO_TARGET_DIR='C:\i'; cargo build --release --locked` | Passato; exit 0, 7m57s; 5 warning Rust `dead_code`. |
| Da PowerShell in `client`: `$env:CARGO_TARGET_DIR='C:\i'; cargo tauri build --ci --bundles nsis -- --locked` | Passato; exit 0, frontend e profilo release compilati; installer NSIS aggiornato creato. 5 warning Rust `dead_code`. |
| `7z t` e `7z l` sull'installer NSIS aggiornato | Passati; archivio valido con 8 file, inclusi `interlude.exe` e `MicrosoftEdgeWebview2Setup.exe`. L'installer contiene l'eseguibile aggiornato da 40.977.408 byte. L'installazione non è stata eseguita. |
| `git diff --check` | Passato. |
| Docker Compose / test API-PostgreSQL live | Non eseguiti: Docker Engine/pipe di Docker Desktop non disponibile in questa sessione. |

Il primo tentativo Tauri con i comandi npm errati è stato riprodotto e corretto. I primi tentativi Rust con il target predefinito hanno riprodotto il limite dei percorsi Windows; i comandi con `CARGO_TARGET_DIR=C:\i` sono quelli che hanno prodotto gli esiti positivi sopra.

## Eseguibili e installer

Build aggiornata con logger e filtro privacy prodotta il 21 dicembre 2026. Hash SHA-256:

| Artefatto | Percorso | Dimensione | SHA-256 |
|---|---|---:|---|
| Eseguibile aggiornato | `C:\i\release\interlude.exe` | 40.977.408 byte | `22E87B10BBE2F48C6A75AA287262A3444BF0E81BE4D636677ACAE66C838BF913` |
| Installer NSIS x64 aggiornato | `C:\i\release\bundle\nsis\INTERLUDE_0.1.0_x64-setup.exe` | 14.523.120 byte | `E10A4E9F5C0F0E60224A154B46196952841B380724B9A6EE895EA4CEA8947A45` |
| Eseguibile preesistente conservato | `releases/interlude-windows-x64.exe` | 41.004.544 byte | `678978A25F68B9D0A5787CC503110E48ADCAD3D8F6B1C1A9F23FCD44A58D3300` |

`7z t` ha confermato l'integrità dell'installer; l'elenco contiene l'eseguibile e il bootstrapper WebView2. L'artefatto preesistente in `releases/` è rimasto intatto. La configurazione dichiara prodotto `INTERLUDE`, icona `icons/icon.ico`, target NSIS e bootstrapper WebView2 incorporato; i collegamenti e il comportamento dell'installer non sono stati provati eseguendolo.

## Prova manuale riproducibile con due PC

Questa prova è ancora da eseguire. Richiede un servizio API/PostgreSQL raggiungibile in HTTPS e un progetto LiveKit Cloud configurato dall'amministratore; non usare un secret LiveKit privato nel client.

1. Installare lo stesso file `INTERLUDE_0.1.0_x64-setup.exe` su due PC Windows x64. Verificare nome/icona, avvio, permesso microfono e presenza/avvio di WebView2.
2. Configurare su entrambi lo stesso URL HTTPS dell'API e il codice di accesso distribuito fuori banda. Configurare l'URL `wss://` del progetto LiveKit Cloud secondo la guida online.
3. Sul PC A creare un DM e generare l'invito personale; trasferire l'invito al proprietario del PC B senza pubblicarlo in una room o chat condivisa. Accettarlo sul PC B.
4. Verificare messaggi in entrambe le direzioni, cronologia dopo riavvio, stato aggiornato tra client, reazioni, thread e typing. Ripetere dopo disconnessione e riconnessione di rete.
5. Entrare nella room vocale da entrambi; provare input/output selezionati, mute, deafen, PTT, volume remoto e uscita/rientro. Negare temporaneamente il microfono in Windows e verificare che la UI fornisca istruzioni utili.
6. Avviare la condivisione schermo, verificare anteprima e permesso, interromperla dall'app e chiudere/rientrare nella room per controllare cleanup e riconnessione.
7. Provare le impostazioni, salvataggio, riavvio e ripristino. Provare installazione sopra la versione precedente, disinstallazione e collegamenti solo su macchine di test.
8. Per dimostrare il rifiuto di un partecipante non invitato serve un terzo account/dispositivo: i due PC autorizzati da soli non verificano il confine negativo.

Registrare versione/hash testati, versione Windows, esito di ogni passaggio e log sanitizzati. Non allegare token o credenziali.

Per raccogliere i log client dopo aver riprodotto un problema, su ogni PC eseguire:

```powershell
$logDir = Join-Path $env:LOCALAPPDATA 'INTERLUDE\logs'
Get-ChildItem -LiteralPath $logDir
Compress-Archive -Path (Join-Path $logDir '*') -DestinationPath (Join-Path $env:USERPROFILE 'Desktop\interlude-client-logs.zip') -Force
```

I file contengono timestamp, tipo di errore e diagnostica di connessione. Trattarli come dati privati e inviarli solo al gestore beta; non allegare screenshot con token, inviti o codici di accesso. Sulla VM, salvare `docker logs --timestamps interlude-api` prima di ricreare il container. Il middleware API evita di registrare body, query e header.

## Collaudo sulla VM Mac prima di invitare i tester

Questo collaudo non è stato eseguito: richiede la VM, un dominio e due PC Windows; per il rifiuto dell'accesso serve anche un terzo account/dispositivo. Annotare commit API/client, hash installer, ora UTC, versione macOS/Windows e risultato di ogni prova. Non incollare log grezzi in canali pubblici.

### Servizi, rete, riavvio e archivio

1. Applicare [HOSTING_MAC.md](./HOSTING_MAC.md) usando `.env.db` per PostgreSQL e `.env.api` per l'API. Verificare che il DB abbia solo rete Docker/loopback e che da Internet siano aperte solo 80/443 per Caddy; le porte 5432 e 8080 non devono rispondere dall'esterno.
2. Da entrambi i PC verificare che `https://DOMINIO/healthz` risponda 200 e che `https://DOMINIO/v1/snapshot?room=test` senza `Authorization` risponda 401. Codice errato nell'app: titolo “Codice di accesso non valido”. URL API pubblico HTTP o URL malformato: rifiuto prima della richiesta.
3. Con Caddy avviato ma API fermata (`docker stop interlude-api`), provare chat e vocale: atteso errore 502/503 spiegato come servizio interno indisponibile, con possibilità di Riprova. Riavviare API e ripetere; non deve servire riavviare il client.
4. Con chat e canali già salvati, eseguire `docker restart interlude-api`, poi `docker restart interlude-db`; verificare che l'API torni healthy e che la cronologia resti. Riavviare tutta la VM, attendere l'avvio automatico di Docker, container e Caddy, poi ripetere il controllo HTTPS da una rete esterna.
5. Generare un backup con il comando di `HOSTING_MAC.md`; verificare il file SQL e ripristinarlo in un database temporaneo separato. Il restore non deve fermare o modificare l'API/DB attivi:

```bash
cd "$HOME/interlude-host"
docker exec interlude-db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" createdb -U "$POSTGRES_USER" "${POSTGRES_DB}_restore"'
docker exec -i interlude-db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "${POSTGRES_DB}_restore"' < "$HOME/interlude-backups/FILE.sql"
docker exec interlude-db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "${POSTGRES_DB}_restore" -Atc "SELECT count(*) FROM lightchat_state; SELECT count(*) FROM lightchat_direct_rooms;"'
docker exec interlude-db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" dropdb -U "$POSTGRES_USER" "${POSTGRES_DB}_restore"'
```

Esito atteso: conteggi sensati per lo stato e le room DM restaurate; poi il DB temporaneo viene eliminato. Il dump contiene messaggi DM in chiaro e hash delle credenziali: conserva il file in area privata e mantieni una copia esterna cifrata.

### Redazione dei log

Usa solo marcatori finti: `CANARY-MSG-TEST` in un messaggio, `CANARY-ACCESS-TEST` come codice errato e un frammento di un invito generato durante la prova. Dopo aver riprodotto errori su chat/DM, client, API e Caddy, verifica localmente che i marcatori di messaggio, codice e invito non compaiano. Il controllo non va fatto su screenshot condivisi:

```powershell
$logDir = Join-Path $env:LOCALAPPDATA 'INTERLUDE\logs'
Select-String -Path (Join-Path $logDir '*.log') -SimpleMatch -Pattern 'CANARY-MSG-TEST','CANARY-ACCESS-TEST'
```

Nessun risultato è atteso. Sul Mac cercare gli stessi marcatori nei log API e Caddy (`docker logs interlude-api` e `$HOME/interlude-logs/access.log`). Caddy deve mantenere la redazione predefinita dell'header `Authorization`; non aggiungere body o header ai log. Dopo un guasto, salvare i log Docker prima di ricreare il container e raccogliere quelli client da entrambi i PC con il comando già riportato sopra. I log possono contenere IP, orari e identificativi tecnici: condividerli solo privatamente.

### Flussi reali da registrare

| Prova | Passi | Esito atteso |
|---|---|---|
| Codice/URL/API | codice errato; host spento; URL invalido; API spenta con Caddy vivo; API ripristinata | Errori distinti e azionabili (accesso negato, server non raggiungibile, 5xx); Retry recupera senza restart del client; il request-id client corrisponde alla riga API. |
| DM e confine di accesso | PC A crea DM e invito; B accetta e scambia messaggi; entrambi riavviano il client; provare invito riusato. Un terzo dispositivo senza credenziale tenta join e token | Messaggi bidirezionali e cronologia persistente; invito monouso rifiutato dopo uso; terzo client riceve 403 senza entrare. Non cancellare i dati WebView: i token DM sono locali. |
| Chat e riconnessione | messaggi, reazioni, thread, typing; togliere la rete a B per 15–20 s, poi ripristinarla | Stato si riallinea dopo il ritorno; messaggio non duplicato; errore e recupero leggibili. |
| Voce e periferiche | due PC in chiamata; prova input/output selezionati, mute/deafen, volume remoto, PTT (F8 predefinito), uscita/rientro; negare il permesso microfono Windows | Audio bidirezionale; PTT apre solo mentre premuto e si chiude su rilascio/blur; mute/deafen coerenti; permesso negato spiega il passaggio Windows; nessun partecipante fantasma. |
| Condivisione schermo | condividere schermo/finestra, vedere preview sul secondo PC, stop, uscire dalla room, chiudere app; ripetere con permesso negato e dopo perdita rete | Preview compare e si rimuove allo stop/uscita; dopo rete interrotta riprende o mostra chiaramente che serve riavvio manuale. |
| Installer | installazione pulita; avvio, WebView2 e icona; upgrade da versione precedente con build a versione superiore; disinstallazione | Nessun errore; dati utente e impostazioni sopravvivono all'upgrade; registrare SmartScreen (installer non firmato) e comportamento alla disinstallazione. La build attuale è 0.1.0: per provare un upgrade serve pubblicare una build con versione superiore. |

Durante ogni prova registrare cosa si è fatto, risultato previsto/ottenuto e ora UTC. Se una funzione si interrompe ma non c'è un errore chiaro, raccogliere il request-id e i log privati di entrambi i PC e della VM prima di ripetere.


## Limiti aperti e sicurezza

- Nessuna chiamata reale tra due PC, nessun accesso a LiveKit Cloud, nessun test di microfono/schermo, retry o permessi Windows.
- Nessun test DB/API reale, nessun restore di backup e nessun hosting sulla VM Mac. Docker daemon non disponibile; la guida Mac descrive una procedura e non certifica un servizio già attivo. PostgreSQL deve rimanere su rete privata e l'API va esposta dietro TLS. Anche la configurazione dei log Caddy nella guida non è stata eseguita sulla VM.
- Le room non-DM si basano su un codice condiviso e non su ACL per risorsa; non sono equivalenti a membership verificata. I token/access code client-side persistono in `localStorage`.
- Il secret LiveKit di produzione deve rimanere solo nell'ambiente del servizio API. CSP Tauri è configurata a `null`, ulteriore punto da valutare prima di una distribuzione pubblica.

## Hardening aggiunto dopo l'audit

Prima della pubblicazione del branch sono state rimosse le credenziali LiveKit predefinite dal client e dalla configurazione versionata del server. Per lo sviluppo locale, `server/.env.example` contiene solo segnaposto; il file `server/.env` deve essere creato localmente ed è ignorato da Git. Docker passa le variabili al server LiveKit e al database; il client legge `INTERLUDE_LIVEKIT_API_KEY` e `INTERLUDE_LIVEKIT_API_SECRET` solo per la modalità locale diretta. La modalità online continua a ricevere token temporanei dal broker API. Questa modifica non è stata ancora ricompilata; gli eseguibili già presenti possono contenere la vecchia configurazione e non vanno considerati aggiornati.

Questa modifica è successiva alla matrice di verifiche e agli artefatti riportati sopra: check, test Rust, build release e installer non sono stati rieseguiti dopo il cambio di configurazione. Il branch contiene quindi sorgente più recente degli eseguibili descritti nel report.
- Non sono stati provati firma Authenticode, reputazione SmartScreen, update/uninstall, consumo RAM/CPU o soglie di fallback audio/video. Non dichiarare questa build beta pronta per un rilascio pubblico senza completare le prove manuali e i limiti sopra.
