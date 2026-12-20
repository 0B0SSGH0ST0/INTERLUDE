# LightChat — Report backend Rust/Tauri

Data: 2026-12-19. Branch attuale: `main`, ultimo push d'integrazione
`f7c38dd` su `origin/main`.

## Sintesi

Completata la parte Rust/Tauri secondo `OPENCODE_BACKEND_TASK.md`: tutti i comandi
dichiarati dalla UI esistente sono implementati e registrati, chat/directory con
merge idempotenti, audio collegato alle sessioni, condivisione schermo in uscita
e **ricezione delle condivisioni remote** con eventi Tauri nel formato atteso da
`ScreenSharePanel.tsx`. Nessun file in `client/frontend/**`, `server/**` o
`shared/proto/**` è stato modificato in questa sessione (le modifiche frontend
già presenti nel working tree sono di un'altra persona/AI e sono state lasciate
intatte durante la fase backend iniziale). Le modifiche successive ai due
checkout e la schermata di avvio sono riportate nell'aggiornamento finale.
Nessuna modifica a Docker, `livekit.yaml` o al JWT esistente.

## Aggiornamento beta — correzioni P0/P1/P2 (2026-12-19)

### P0 — `chat_open` non si blocca più (timeout, lock, race)

File: `src/chat.rs`, `src/main.rs`, `src/net/mod.rs`.

- **Timeout effettivo 10 s**: nuova costante `net::CONNECT_TIMEOUT` e helper
  `net::connect_room(server_url, token)` usato sia dalla chat sia dalla voce.
  Allo scadere il future di `Room::connect` viene droppato (tentativo abortito,
  nessuna risorsa appesa) e la UI riceve:
  «connessione scaduta dopo 10 s: il server LiveKit non è raggiungibile
  all'indirizzo configurato (serverUrl)». Il timeout JS da 20 s della UI resta
  come rete di sicurezza, ma il backend fallisce prima e libera tutto.
- **Nessun lock tenuto durante la connessione**: `chat_open` prima toglie la
  connessione precedente dallo stato e la chiude in un task separato, poi
  connette **senza** tenere il `Mutex` di `AppState.chat`; `chat_poll` e gli
  altri comandi non restano bloccati in attesa. Stessa correzione per
  `join_room` (il lock `session` non è più tenuto durante `connect`).
- **Richieste concorrenti / cambi rapidi**: `AppState.chat_generation`
  (`AtomicU64`) viene incrementato a ogni `chat_open`. Prima dell'installazione
  il codice ricontrolla la generazione (due volte: prima e dopo aver preso il
  lock): una connessione completata in ritardo la cui generazione è superata
  viene chiusa e la sua chiamata restituisce
  «Connessione annullata: il canale è cambiato», senza sovrascrivere lo stato
  più recente. Vale anche per doppi click su «Riprova».
- **Riprova reale**: in caso di errore/timeout nessuna connessione resta
  installata (`chat_poll` → `connected: false`), quindi una nuova `chat_open`
  (pulsante Riprova / `reconnectChat` della UI) parte pulita, chiude il
  residuo e ricrea la connessione con timeout pieno.
- I loop eventi di chat e voce non terminano più al primo `Disconnected`:
  l'SDK può riconnettere da solo (`Reconnected` → nuova richiesta di sync);
  il loop finisce quando il canale eventi si chiude davvero.

### P2 — `serverUrl` opzionale (contratto per la UI)

File: `src/net/mod.rs`, `src/chat.rs`, `src/main.rs`.

- `resolve_server_url(Option<&str>)`: `None`/vuoto/spazi → `ws://localhost:7880`
  (comportamento storico, chiamate esistenti senza il campo invariate);
  altrimenti richiede URL completo `ws://host[:porta]` o `wss://host[...]` senza
  spazi, altrimenti errore leggibile
  («serverUrl non valido: usare un indirizzo ws:// o wss://, es. ws://192.168.1.10:7880»).
- Comandi modificati (retrocompatibili, nuovo argomento **opzionale**):
  - `chat_open(room, identity, name, serverUrl?)`
  - `join_room(room, identity, name, inputDevice?, outputDevice?, serverUrl?)`
- Il token JWT resta quello esistente (stanza/grant invariati): il server
  puntato da `serverUrl` deve avere le stesse chiavi API configurate nel
  client (`API_KEY`/`API_SECRET` di sviluppo). Cambia solo l'indirizzo; nessun
  supporto a chiavi diverse è previsto da questa modifica.

### P1 — Server/canali/messaggi: verifiche e fix

File: `src/protocol.rs`, `src/chat.rs` (resto invariato rispetto al report sopra).

- Rename di un canale con `room`/`description` vuote non azzera più i valori
  già noti (`merge_channel`): la stanza custom (es. da invito) sopravvive alle
  modifiche in arrivo in qualsiasi ordine. Test dedicato aggiunto.
- Confermato per lettura e test esistenti: secondo client riceve upsert
  server/canale (data packet directory), snapshot di sync messaggi e directory
  alla riconnessione senza duplicati (merge per id), reazioni/thread applicati
  anche a messaggi già presenti, typing con TTL/throttle, errori di invio
  propagati alla UI (il messaggio non viene aggiunto in locale se il publish
  fallisce).
- **Persistenza dopo riavvio (stato attuale)**: directory e cronologia sono
  conservate *sul dispositivo* dalla UI in `localStorage` (`lc-servers`,
  `lc-messages`) e riallineate fra peer via snapshot alla riconnessione. Lato
  backend la `ChatConnection` è volatile per connessione. Se tutti i client
  sono offline insieme, un dispositivo nuovo non recupera nulla: la
  persistenza condivisa richiede un servizio applicativo su Postgres
  (presente nella compose, senza backend) — da progettare, nessuna modifica a
  Docker/`shared/proto` fatta qui.

### P1 — Impostazioni: cosa è realmente applicato

Nessun nuovo comando è stato aggiunto che restituisca successo senza applicare
la modifica. Matrice (verificata nel codice):

| Impostazione | Effetto | Quando |
|---|---|---|
| `inputDevice` / `outputDevice` | Dispositivo microfono/casse della sessione voce | **Al rientro nel canale vocale** (riavvio sessione: la UI passa i nomi scelti a `join_room`). Un cambio a chiamata attiva non sposta lo stream in corso. |
| Volume microfono (`audio_set_input_volume`) | Guadagno PCM in cattura | Immediato |
| Volume di ascolto (`audio_set_output_volume`) | Guadagno nel callback di playback | Immediato |
| Volume singoli partecipanti (`audio_set_peer_volume`) | Guadagno nel mixer remoto | Immediato (incluso valore impostato prima che il peer compaia) |
| Mute / deafen | Silenzio in cattura (DTX: nessun pacchetto) / playback fermato | Immediato; il ripristino dello stato microfono precedente al deafen è gestito dalla UI (`set_muted`+`set_deafened` insieme) |
| Push-to-talk (`audio_set_push_to_talk`/`audio_set_ptt_active`) | Gate sulla cattura dal `AudioControls` condiviso | Immediato |
| Livello microfono (`audio_input_level`) | RMS del frame catturato | Solo lettura, aggiornato dalla cattura |
| Scelta motore di riduzione rumore (DFN3/RNNoise/off nella UI) | **Non cablata**: nessun comando backend; la sorgente usa sempre AEC/NS/AGC di libwebrtc | Mancante — la UI non deve presentarla come applicata finché non viene collegata |
| `serverUrl` | Indirizzo LiveKit di chat e voce | Alla prossima `chat_open`/`join_room` |

### P0/P1 — Voce e condivisione: esiti della revisione

- `join_room` con timeout (vedi sopra): una connessione fallita/scaduata non
  lascia sessioni installate e la UI non entra nello stato attivo (imposta
  `voiceChannelId` solo a successo). Rientro nella stessa stanza: sequenza
  leave→join già gestita dalla UI; backend libera cattura/playback/room in
  `CallSession::disconnect`.
- Condivisione schermo: comandi invariati e già verificati al giro precedente
  (`screen_share_sources`, `start_screen_share`, `stop_screen_share`,
  `screen_share_status`; eventi con payload invariati). Alla disconnessione
  della room viene emesso `lightchat-screen-ended` per ogni SID attivo.

### Verifiche di questa beta

Stesso ambiente della sezione sotto, in `client/src-tauri`:

| Comando | Esito |
|---|---|
| `cargo check --locked` | ✅ exit 0 (warning residui di dead code preesistenti) |
| `cargo test --locked` | ✅ exit 0 — lib 27 passed, bin 48 passed, doc-test 0 (nuovi: `server_url_*` ×3, `invalid_server_url_is_rejected_before_connecting`, `channel_rename_preserves_custom_room`) |
| `cargo build --release --locked --features tauri/custom-protocol` | ✅ exit 0 in 3m27s (incrementale) — eseguibile: `C:\lctarget\release\lightchat.exe` |

Non eseguibili qui (dichiarato, non dati per passanti): prova con due client
reali + LiveKit (voce 1:1, chat incrociata, share), prova del timeout con
server spento/spento a comando in corso, prova microfono/casse reali. Servono
due macchine/client e un operatore: restano verifiche manuali necessarie,
in particolare: (1) avviare la beta con LiveKit spento → dopo ~10 s deve
comparire l'errore di timeout e «Riprova» con LiveKit acceso deve connettere;
(2) due client nello stesso canale vocale: audio bidirezionale, mute/deafen,
volume singolo; (3) cambio canale rapido ripetuto senza crash né chat sulla
stanza sbagliata; (4) secondo PC con `serverUrl` impostato dalla UI.

### File modificati in questa beta

- `client/src-tauri/src/main.rs` — `chat_open`/`join_room` riscritti (timeout via `connect_room`, niente lock in attesa, generazione anti-race, `serverUrl`), `chat_generation` in `AppState`.
- `client/src-tauri/src/net/mod.rs` — `CONNECT_TIMEOUT`, `NetError::ConnectTimeout`, `resolve_server_url`, `connect_room`, loop eventi senza break su `Disconnected`, test `server_url_*`.
- `client/src-tauri/src/chat.rs` — `connect_with_url` con timeout/URL, loop senza break su `Disconnected`, test URL invalido.
- `client/src-tauri/src/protocol.rs` — `merge_channel` (room/descrizione preservate) + test.

`Cargo.toml`/`Cargo.lock` invariati in questa beta (nessuna nuova dipendenza).

## Ambiente di verifica

Su questo PC le build richiedono l'ambiente Visual Studio e un target breve:
con il percorso lungo di default, `cl.exe` di `webrtc-sys` supera il limite
`MAX_PATH` di Windows e non risolve gli header (`absl/.../stringify_sink.h`).
Usati, senza cancellare dati di altri processi:

```bat
call "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
set CARGO_TARGET_DIR=C:\lctarget
cd /d "C:\Users\colom\Documents\Progetto predefinito\LightChat\client\src-tauri"
```

## Modifiche effettuate in questa sessione

### 1. Avvio e comandi desktop (`src/main.rs`, `src/ui/mod.rs`)

- Implementate le quattro funzioni dei comandi share **dichiarati ma mancanti**
  (la sola registrazione in `generate_handler!` causava `cannot find function`):
  `screen_share_sources(kind)`, `start_screen_share(sourceId, kind, label, fps, maxHeight)`,
  `stop_screen_share()`, `screen_share_status()`. Firme e nomi camelCase allineati
  a `store.tsx`/`Dialogs.tsx`; i risultati (`ShareSource[]`, `ShareStatus`) sono
  gli stessi tipi già attesi dalla UI.
- `join_room` riceve ora `tauri::AppHandle` e lo passa alla sessione vocale:
  serve al backend per emettere gli eventi schermo remoti (vedi punto 4).
- `leave_room` ferma prima la condivisione locale, poi chiude la chiamata.
- Errori restituiti alla UI: stringhe localizzate e leggibili (es. "nessuna
  chiamata attiva", "condivisione schermo gia' attiva", errori di
  pubblicazione/dispositivo propagati con contexto).
- `src/ui/mod.rs`: rinominata variabile inutilizzata (`server` → `_server`) per
  eliminare un warning. I placeholder legacy `get_servers`/`get_channels` restano
  solo nella lib e non sono registrati nel binario né usati dalla UI.

Verifica contratti: tutti i comandi invocati da `store.tsx` e `Dialogs.tsx`
(`join_room`, `leave_room`, `set_muted`, `set_deafened`, `voice_status`,
`audio_devices`, `audio_set_*`, `audio_input_level`, `chat_*`,
`screen_share_*`) risultano implementati e registrati, con argomenti camelCase
corrispondenti (`sourceId`, `maxHeight`, `messageId`, `rootId`, `replyId`,
`inputDevice`, `outputDevice`).

### 2. Server, canali e chat (`src/protocol.rs`, `src/directory.rs`, `src/chat.rs`)

- **Merge snapshot corretto**: `merge_messages` scartava reazioni e risposte
  thread di messaggi già presenti localmente (teneva la prima copia). Ora le
  due copie vengono unite (`merge_message_copies`): reazioni unite per emoji
  (utenti già noti per primi, poi i nuovi), thread uniti per id e riordinati.
  Niente duplicati per id.
- **Canali orfani bufferizzati**: un `UpsertChannel` arrivato prima del suo
  `UpsertServer` non viene più perso; `DirectoryState` lo conserva in
  `pending_channels` e lo applica appena il server diventa noto (anche via
  snapshot). Aggiornamenti duplicati dello stesso canale in attesa sostituiscono
  la copia precedente.
- Corretti due difetti preesistenti nei test: il tipo del timestamp nello
  snapshot test di `chat.rs` (`usize` → `u64`) e il test
  `sync_snapshot_applies_only_to_requester`, che confrontava un client con sé
  stesso (ora usa un'identità diversa dal richiedente).
- Rimossi import/variabili inutilizzati segnalati dal compilatore.

Persistenza: la cronologia è conservata sul dispositivo dalla UI
(`localStorage`: `lc-servers`, `lc-messages`) e riallineata via snapshot peer
(`chat_sync`/`SyncRequest`); lato backend `ChatConnection` è volatile per
connessione. **Limite**: se tutti i client vanno offline insieme, la storia
non è recuperabile da un dispositivo nuovo. Una persistenza condivisa durevole
richiede un servizio applicativo che usi il Postgres già presente nella
compose (oggi senza backend/API applicativa): fuori perimetro di questa
sessione, da progettare a parte.

### 3. Voce e impostazioni audio (`src/audio/mod.rs`, `src/net/mod.rs`)

- `AudioControls` di default ora parte a 100% input/output (prima 0): se la UI
  non applica in tempo i valori salvati, la chiamata non è muta per difetto.
  I valori salvati continuano a essere applicati all'avvio da `store.tsx`.
- `set_peer_volume` memorizza il volume anche se il partecipante non è ancora
  nella mappa remota (slider mosso durante il join): prima il valore veniva
  scartato e il poll successivo lo riportava a 100%.
- Confermato per lettura del codice: ingressi/uscite reali via CPAL con nome
  dispositivo scelto al rientro in chiamata (`join_room` → `connect`), mute,
  deafen, push-to-talk (stato condiviso `AudioControls` letto dal callback di
  cattura), livello microfono RMS, volume per partecipante applicato nel mixer.
  Dispositivo inesistente/non a 48 kHz → errore leggibile restituito alla UI.

### 4. Condivisione schermo (`src/video/mod.rs`, `src/net/mod.rs`, `src/main.rs`)

Uscita (locale):

- Gli import usano `livekit::webrtc::*` (ri-esportazione di libwebrtc da parte
  di LiveKit): **non** serve una dipendenza diretta `libwebrtc`, che non è
  presente in `Cargo.toml` (era la causa dell'errore `E0433` nel lib target).
- `maxHeight` ha ora la semantica attesa dalla UI (limite di altezza
  720p/1080p, clamp 240–1080) con larghezza comunque ≤1920 e dimensioni pari;
  prima veniva usato come limite del lato lungo.
- Se lo spawn del thread di cattura fallisce, la traccia pubblicata viene
  rimossa (niente pubblicazione "muta" orfana).
- Un errore permanente del capturer (es. finestra chiusa) ferma il loop invece
  di ripubblicare all'infinito l'ultimo frame.
- Capture via DesktopCapturer di libwebrtc, publish
  `TrackSource::Screenshare` H264, limite selezionabile fino a 60 FPS
  (TrackPublishOptions e ciclo di cattura configurati entrambi), conversione
  BGRA→I420. Il default resta 30 FPS; l'effettivo dipende da PC, sorgente e rete.

Ricezione (remota) — **nuova**, contratto esatto di `ScreenSharePanel.tsx`:

- Su `TrackSubscribed` con `publication.source() == Screenshare` viene creato
  un `NativeVideoStream` per traccia. I frame vengono convertiti in anteprima:
  downscale a max 1280px di larghezza, I420→BGRA→RGB, codifica JPEG, Base64.
- Emissione `lightchat-screen-frame` con payload
  `{ trackSid, participantIdentity, participantName, dataUrl }` dove
  `dataUrl = "data:image/jpeg;base64,..."`.
- Emissione `lightchat-screen-ended` con payload `{ trackSid }` a fine stream,
  su `TrackUnsubscribed`/`TrackUnpublished` e alla disconnessione della room
  (per ogni SID screenshare attivo).
- **Throttle**: al massimo 1 anteprima ogni 200 ms (5 fps) per traccia; i frame
  intermedi vengono scartati senza codifica. Buffer di appoggio BGRA/RGB
  riutilizzati tra i frame (niente allocazioni ripetute nel loop).
- Thread/task: un task tokio per traccia remota (limitato dal numero di
  partecipanti che condividono); alla chiusura della chiamata i task degli
  eventi vengono abortiti, gli stream terminano con la room e la UI azzera
  comunque le anteprime al cambio di `voiceChannelId`.

## Dipendenza aggiunta (motivata)

`jpeg-encoder = "=0.6.0"` in `Cargo.toml` (lock aggiornato: +1 pacchetto, nessuna
dipendenza transitiva). Ruolo: unico scopo è codificare in JPEG le anteprime
remote che il contratto UI impone in formato `data:image/jpeg;base64,...`;
nessun encoder JPEG era già presente nelle dipendenze. Licenza MIT/Apache-2.0
(conforme ad `AGENTS.md`), crate puro Rust, nessuna dipendenza a pagamento.
Base64 è invece implementato in poche righe nel modulo video, senza crate.

## Test aggiunti/modificati

- `src/video/mod.rs`: `scale_to_limits_respects_height_and_width`,
  `base64_matches_known_vectors`, `preview_dimensions_cap_width`,
  `remote_frame_encodes_jpeg_data_url` (verifica SOI JPEG nel data URL),
  `screen_payloads_use_ui_field_names` (nomi esatti dei campi degli eventi).
- `src/protocol.rs`: `sync_snapshot_merges_reactions_and_thread_for_existing_message`.
- `src/directory.rs`: `orphan_channel_is_applied_when_server_arrives`.
- `src/audio/mod.rs`: `controls_default_to_full_volume`.
- `src/chat.rs`: correzione tipo timestamp nel test snapshot e identità del
  client "altro" nel test di destinazione snapshot.

## Verifiche eseguite

Ambiente come sopra, in `client/src-tauri`:

| Comando | Esito |
|---|---|
| `cargo check --locked` | ✅ exit 0 (solo warning preesistenti di dead code/import in moduli non usati dal binario) |
| `cargo test --locked` | ✅ exit 0 — lib: 24 passed; bin: 43 passed; doc-test: 0 |
| `cargo build --release --locked --features tauri/custom-protocol` | ✅ exit 0 in 11m29s (`C:\lctarget\release\lightchat.exe`, ~39 MB); rieseguito anche `cargo check --locked` finale a codice congelato: exit 0 |

Prima dei fix in questa sessione il check falliva con errori reali:
`E0433 libwebrtc` non linkato nel lib target, comandi share registrati ma non
definiti, `#[tauri::command]` mancanti; i test non compilavano per il tipo
timestamp. Tutti corretti alla radice, senza toccare la UI.

Non eseguiti al primo passaggio (gli esiti finali sono aggiornati nella
sezione conclusiva di questo report):

- Smoke test end-to-end con due client reali + server LiveKit locale
  (chat/voce/share con microfono, casse e cattura schermo veri).
- Verifica runtime del renderer anteprime nella webview (permessi evento, vedi sotto).
- Frontend `npm ci/check/test/build`: eseguiti nel follow-up, vedere la
  tabella finale.

## Limiti rimasti e modifiche richieste

1. **Permesso Tauri per gli eventi**: risolto nel follow-up del 2026-12-19
   aggiungendo `client/src-tauri/capabilities/default.json`, limitato alla
   finestra `main` e ai permessi `core:event:allow-listen` /
   `core:event:allow-unlisten`. La build valida la capability; l'ascolto nella
   webview resta da confermare in una prova manuale dell'app.
2. **Reseed della directory lato UI**: a ogni `chat_open` la UI ri-pubblica
   l'intera directory locale (`chat_upsert_server/channel` per tutto lo
   snapshot). Il merge backend è last-write-wins: un rename ricevuto da un
   altro client può essere sovrascritto da un reseed locale non aggiornato.
   Per evitare conflitti si raccomanda alla UI di seminare solo alla prima
   creazione (non a ogni riconnessione) e di affidarsi allo snapshot di sync;
   in alternativa serve un timestamp/revision nel protocollo (modifica a
   `shared/proto`, da concordare prima secondo `AGENTS.md`).
3. **Persistenza condivisa**: come sopra, la storia vive sui dispositivi
   (localStorage UI + snapshot fra peer). Se tutti sono offline, un nuovo
   dispositivo riparte vuoto. Serve un servizio applicativo su Postgres.
4. **Audio di sistema nella share**: non catturato. La UI attualmente avvia
   la share con `audio: false`, quindi non viene promesso ciò che non esiste;
   il toggle in dialog resta solo un'impostazione salvata.
5. **Impostazioni rumore UI**: le opzioni DeepFilterNet/RNNoise della UI non
   sono collegate al backend; la pipeline usa sempre AEC/NS/AGC di libwebrtc
   nella sorgente nativa. Cablare la scelta (o rimuoverla dalla UI) richiede
   una decisione di prodotto.
6. **Dispositivi solo 44,1 kHz**: la pipeline richiede 48 kHz; un dispositivo
   senza 48 kHz produce un errore leggibile ma nessuna chiamata. Un resampler
   è fuori scope attuale.
7. **Anteprima remota 5 fps / max 1280px**: scelta deliberata di budget
   (CPU/RAM); testo piccolo potrebbe risultare poco leggibile in anteprima.
   La traccia LiveKit resta a piena risoluzione per eventuali viste future.
8. **Warning residui non bloccanti**: dead code in moduli legacy
   (`ui::get_servers/get_channels` non registrati, metodi `AudioCapture::start`
   non usati, campi mai letti) — pulizia rimandata per non toccare codice fuori scope.

## File modificati in questa sessione

- `client/src-tauri/src/main.rs` — comandi share mancanti, `AppHandle` in `join_room`.
- `client/src-tauri/src/video/mod.rs` — import via `livekit::webrtc`, `maxHeight`, cleanup/spawn, errore permanente, anteprime (JPEG/Base64/payload), test.
- `client/src-tauri/src/net/mod.rs` — ricezione screenshare remota + eventi, throttle, cleanup; volume peer anticipato.
- `client/src-tauri/src/protocol.rs` — merge snapshot con unione reazioni/thread.
- `client/src-tauri/src/directory.rs` — buffer canali orfani.
- `client/src-tauri/src/chat.rs` — fix test (tipo timestamp, identità destinatario), import inutilizzato.
- `client/src-tauri/src/audio/mod.rs` — default volumi 100% + test.
- `client/src-tauri/src/ui/mod.rs` — variabile inutilizzata.
- `client/src-tauri/Cargo.toml` / `Cargo.lock` — `jpeg-encoder 0.6.0` (vedi motivazione).

Le altre modifiche presenti nel working tree (frontend e parti backend delle
sessioni precedenti) non sono state toccate né sovrascritte.

## Stato finale e verifiche — 2026-12-19

Questa sezione aggiorna i conteggi e lo stato operativo riportati sopra.
La build riesce, ma la beta **non è verificata end-to-end e non va dichiarata
pronta per due PC** finché non viene eseguito il test reale descritto sotto.

### Modifiche backend di questo follow-up

- `client/src-tauri/src/chat.rs`: `chat_sync` richiede sia snapshot chat sia
  snapshot directory; lo stesso sync combinato parte alla riconnessione. La
  chiusura del canale eventi aggiorna lo stato a disconnesso e incrementa la
  revisione.
- `client/src-tauri/src/main.rs`: una gara tra `join_room` concorrenti libera
  il lock prima della disconnessione perdente; `leave_room` chiude la voce
  anche se l'arresto share fallisce; alla chiusura Tauri ferma share, voce e
  chat prima del runtime Tokio. Una cattura share terminata autonomamente viene
  rilevata e la traccia LiveKit viene rimossa.
- `client/src-tauri/src/video/mod.rs`: lo stop risveglia il thread di cattura,
  attende il join su `spawn_blocking` e marca la cattura terminata anche in
  caso di panic.
- `client/src-tauri/src/net/mod.rs`: gli eventi `lightchat-screen-ended` sono
  idempotenti; frame e terminazione remoti seguono il payload già atteso dalla
  UI e vengono ripuliti alla disconnessione.
- `client/src-tauri/src/protocol.rs`: messaggi/thread con ID, autore e testo
  vuoti o campi fuori limite vengono rifiutati.
- `client/src-tauri/capabilities/default.json`: capability della sola finestra
  `main` con permessi minimi `core:event:allow-listen` e
  `core:event:allow-unlisten`, necessari al listener delle anteprime Tauri.
- Nessun file `client/frontend/**`, `server/**` o `shared/proto/**` è stato
  modificato da questo follow-up; nessun commit/push eseguito.

### Verifiche automatiche finali

| Comando | Esito |
|---|---|
| `cargo check --locked` | ✅ exit 0; restano warning Rust `dead_code` in API legacy/non usate |
| `cargo test --locked` | ✅ exit 0 — 28 test lib, 49 test binario, 0 doc-test |
| `cargo build --release --locked --features tauri/custom-protocol` | ✅ exit 0; eseguibile aggiornato in `C:\lctarget\release\lightchat.exe` (39.362.048 byte) |
| `cargo fmt -- --check` | ⚠️ exit 1 per formattazione preesistente in più file Rust (`build.rs`, `audio`, `chat`, `directory`, `main`, `net`, `protocol`); non è stato lanciato `cargo fmt` per evitare riformattazioni massive non pertinenti |
| `npm ci` | ✅ exit 0; 0 vulnerabilità riportate; warning npm di script `esbuild` non approvato dalla policy script locale |
| `npm run check` | ✅ exit 0 |
| `npm test` | ✅ exit 0 — 8 test |
| `npm run build` | ✅ exit 0 |

Il build release è stato eseguito con Visual Studio 18 Build Tools e
`CARGO_TARGET_DIR=C:\lctarget`. Il codice non contiene chiamate `.unwrap()` in
`client/src-tauri/src/` (i warning residui sono di codice inutilizzato, non
errori di compilazione).

### Prova LiveKit e prova manuale a due PC

- Il container `server-livekit-1` è in esecuzione, ma `docker inspect` mostra
  mapping host vuoti per TCP 7880/7881 e UDP 50000–50100. La prova
  `Test-NetConnection 127.0.0.1 -Port 7880` restituisce
  `TcpTestSucceeded: False`.
- Non sono stati avviati due client e non sono state provate voce
  bidirezionale, mute/deafen reali o condivisione schermo su due dispositivi.
  La capability Tauri compila, ma il rendering eventi nella webview non è
  stato verificato manualmente.
- I test automatici non dimostrano queste funzioni. Pertanto restano da
  verificare chat/reazioni tra due client, riconnessione, voce, share remota e
  recupero dei dati dopo il riavvio.
- Nessun profilo `cargo bench` o misura reale di CPU/RAM è stato eseguito. La
  stima già presente nel codice (`~80–120 MB`, CPU `~2–4%`) non dimostra i
  target `<80 MB` e `<5%`; la stima RAM può superarli.

Per una prova riproducibile su due PC nella stessa LAN, dopo aver autorizzato
e applicato i port mapping necessari:

```bat
cd /d "C:\Users\colom\Documents\Progetto predefinito\LightChat"
docker compose -f server/docker-compose.yml up -d
set CARGO_TARGET_DIR=C:\lctarget
cd /d "C:\Users\colom\Documents\Progetto predefinito\LightChat\client\src-tauri"
cargo build --release --locked --features tauri/custom-protocol
C:\lctarget\release\lightchat.exe
```

Il secondo PC deve usare `serverUrl=ws://<IP-LAN-del-PC-host>:7880` e aprire
la stessa stanza; sul PC host e sul firewall di rete devono essere consentiti
TCP 7880/7881 e UDP 50000–50100. **La compose attuale non pubblica queste porte**:
non ho modificato `server/docker-compose.yml`, perché la modifica di porte è
protetta dalle istruzioni del progetto e richiede autorizzazione.

### Persistenza e limiti funzionali ancora aperti

- Nei medesimi profili/app, directory e messaggi (incluse reazioni e thread
  salvati dalla UI) sono conservati in `localStorage`; gli snapshot LiveKit
  aiutano a sincronizzare i peer quando almeno uno è online. Non esiste un
  archivio applicativo condiviso: se entrambi sono offline, un nuovo client o
  un profilo senza cache locale non può recuperare la cronologia.
- Il protocollo delle reazioni trasporta add/remove in tempo reale, ma gli
  snapshot uniscono gli utenti presenti senza tombstone/versione di rimozione;
  una copia remota obsoleta può quindi ripristinare una reazione rimossa.
- La UI ripubblica la directory locale a ogni `chat_open`: un reseed obsoleto
  può sovrascrivere un rename remoto. Modifica richiesta alla UI: fare upsert
  solo alla creazione/modifica esplicita, non al reconnect; in alternativa
  occorre una revisione/timestamp coordinata nel protocollo.
- Variare dispositivo audio richiede rientrare nel canale vocale; volumi,
  mute/deafen e push-to-talk sono immediati nel codice. L'audio di sistema
  nella condivisione e la selezione delle opzioni DeepFilterNet/RNNoise dalla
  UI non sono implementati.
- Non sono implementati il fallback CPU-driven RNNoise/bypass e il fallback
  video VRAM-driven a VP8 software 720p; non è verificato né implementato lo
  stop del decode quando la finestra è coperta.
- `serverUrl` supporta `ws://` e `wss://`, ma l'app firma attualmente token
  con credenziali di sviluppo incorporate nel client. Per un hosting gestito
  (ad esempio LiveKit Cloud) o Internet pubblico occorrono emissione JWT
  lato server, credenziali non incluse nell'eseguibile, WSS/TLS e configurazione
  TURN/NAT; non è stato configurato un provider gestito.

### Autorizzazioni necessarie per completare la beta

1. Autorizzare l'aggiornamento dei port mapping in
   `server/docker-compose.yml` (e il relativo firewall) per provare due PC in
   LAN senza alterare `server/livekit.yaml`.
2. Se serve recupero condiviso dopo che tutti i client sono offline,
   autorizzare un servizio applicativo API + persistenza su Postgres (schema,
   migrazioni e integrazione client); LiveKit da solo non è un archivio chat.
3. Per reti differenti, scegliere un hosting (LiveKit Cloud o VPS) e
   autorizzare il servizio backend per token JWT e configurazione WSS/TURN.

## Aggiornamento — archivio online e build Windows

Questa sezione prevale sulle precedenti note che descrivevano l'assenza di
persistenza condivisa e di un broker token. La modalità locale resta disponibile;
la persistenza durevole e i token LiveKit Cloud si attivano compilando API URL e
codice condiviso nelle impostazioni.

### Implementazione

- Nuovo servizio `server/api`: API Axum, migrazione PostgreSQL, endpoint health,
  token LiveKit short-lived, snapshot e mutazioni persistite. Le mutazioni
  acquisiscono un lock transazionale sulla riga workspace e un ledger di
  `eventId` idempotente; server/canali/inviti, messaggi, thread e reazioni sono
  salvati in PostgreSQL anche quando tutti i client sono offline.
- `client/src-tauri/src/cloud.rs` e `client/src-tauri/src/chat.rs` collegano API,
  snapshot iniziale e poll periodico. In cloud, le mutazioni vengono salvate
  prima della pubblicazione LiveKit; se LiveKit è temporaneamente indisponibile
  il dato salvato può comunque sincronizzarsi al poll successivo. Errori API
  sono restituiti alla UI e lo stato dell'archivio è esposto esplicitamente.
- La directory online è autorevole: gli snapshot rimpiazzano i dati locali
  obsoleti e la UI non ripubblica la cache all'apertura/riconnessione. La
  rimozione reazione è persistita come operazione ordinata; retry duplicati non
  ripristinano l'evento di add. La creazione server usa ID UUID così server con
  nomi identici restano distinguibili.
- Aggiunta alla UI la configurazione API URL/codice, indicatore stato archivio
  e passaggio dei parametri a `chat_open` e `join_room`. È stato aggiunto
  `chat_close` per rilasciare la connessione testuale se il workspace cloud è
  vuoto.
- Il codice condiviso è un segreto beta globale memorizzato in localStorage:
  non è autenticazione multiutente, non va usato per un servizio pubblico e
  deve essere distribuito privatamente. Le chiavi LiveKit e PostgreSQL restano
  solo sul server.
- La modalità locale Docker e `server/livekit.yaml` non sono stati modificati.
  Nessun servizio a pagamento è stato attivato. `README_BETA_ONLINE.md`
  descrive VPS, TLS, LiveKit Cloud, PostgreSQL, costi indicativi, build e
  passaggi per i due tester.

### Contratti frontend

- `chat_open(room, identity, name, serverUrl?, apiUrl?, accessCode?)`.
- `join_room(room, identity, name, inputDevice?, outputDevice?, serverUrl?,
  apiUrl?, accessCode?)`.
- `chat_poll` aggiunge `cloudEnabled` e `cloudConnected`; in modalità online
  `servers` e `messages` sono snapshot autorevoli, non delta da unire alla
  cache stale.
- L'indirizzo API pubblico deve essere HTTPS; `HTTP` è accettato soltanto su
  localhost. `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET` non vanno esposti al
  client.

### Verifiche misurate

| Comando/prova | Risultato |
|---|---|
| `npm ci` | ✅ 211 pacchetti installati, 0 vulnerabilità riportate; warning npm di `esbuild` con install script non approvato dalla policy locale |
| `npm run check` | ✅ completato |
| `npm test` | ✅ 9 test passati |
| `npm run build` | ✅ completato |
| `cargo check --locked` | ✅ completato dal percorso `client/src-tauri`; warning residui `dead_code` |
| `cargo test --locked` | ✅ 41 test lib + 54 test binario, 95 totali; 0 doc-test |
| API `cargo test --locked` | ✅ 16 test passati |
| API + PostgreSQL temporaneo isolato | ✅ health, upsert server/canale, message/thread, add/remove reaction, dedupe; lo snapshot dopo arresto e riavvio API conserva server, messaggio e thread e non ripristina la reazione rimossa |
| `cargo build --release --locked --features tauri/custom-protocol` | ✅ completato con Visual Studio Build Tools e `CARGO_TARGET_DIR=C:\lctarget`; binario `C:\lctarget\release\lightchat.exe` |

Il primo `cargo test` lanciato dalla root senza caricare
`client/src-tauri/.cargo/config.toml` aveva fallito il link MSVC per mismatch
CRT. Eseguito dal percorso `client/src-tauri`, dove viene applicato
`target-feature=+crt-static`, il test completo è passato.

La prova API/PostgreSQL ha usato container PostgreSQL temporaneo senza volume
persistente, poi rimosso; non ha toccato il database locale esistente.

### Prove non eseguite e limiti residui

- Non sono disponibili credenziali LiveKit Cloud né un secondo PC: non sono
  state provate voce bidirezionale, mute/deafen reali, screen share tra reti,
  riconnessione su Internet o accesso da un'installazione senza cache. Queste
  prove restano necessarie e la beta non è dichiarata pronta end-to-end.
- Il container LiveKit locale già in esecuzione non espone host port mapping
  (TCP 7880/7881 e UDP 50000–50100); non l'ho ricreato per non alterare i
  container/dati presenti. Il file compose dichiara mapping, ma va verificato
  con un avvio controllato prima del test locale.
- Le anteprime remote schermo restano immagini JPEG qualità 70, limitate a
  circa 5 frame/s (`PREVIEW_INTERVAL_MS = 200`); non sono un flusso video
  nativo e possono consumare CPU/banda. Non è stato misurato l'obiettivo RAM
  <80 MB o CPU <5%.
- L'API restituisce al frontend fino agli ultimi 300 messaggi; il database
  conserva fino a 100.000 messaggi per canale. Backup PostgreSQL, restore,
  autenticazione per account, rate limiting, gestione inviti con scadenza e
  prova di carico restano attività operative/prodotto.
- Il packaging NSIS è configurato in `tauri.conf.json`; il bundle esistente è
  `releases/LightChat_0.1.0_x64-setup.exe`. È stato inoltre compilato un
  installer Inno Setup con il frontend incorporato nell'eseguibile: i dettagli
  sono nell'aggiornamento finale.

### File aggiunti/modificati per l'estensione online

- Aggiunti `server/api/**`, `client/src-tauri/src/cloud.rs`,
  `README_BETA_ONLINE.md` e `.dockerignore`.
- Modificati `client/src-tauri/Cargo.toml`/`Cargo.lock`,
  `client/src-tauri/src/{main.rs,chat.rs,directory.rs,lib.rs}`,
  `client/src-tauri/tauri.conf.json` e schemi Tauri generati.
- UI/contratti aggiornati in `client/frontend/src/features/lightchat/{store.tsx,types.ts,logic.ts,data.ts}`,
  `components/{Dialogs.tsx,ChatArea.tsx}` e `tests/logic.test.mjs`.
- Nessuna modifica a `server/docker-compose.yml`, `server/livekit.yaml` o
  `shared/proto/` durante l'estensione online originale.

## Integrazione dei checkout Desktop/Documenti e verifiche finali (2026-12-19)

- La branch `feat/missing-features` (`eb708ca`) con backend online, API
  PostgreSQL, frontend completo e packaging NSIS era già stata integrata e
  pubblicata su `origin/main` (`501037a`, poi `e8fabf1`). Il checkout Desktop è
  stato aggiornato in fast-forward; il suo backend locale precedente è stato
  conservato nello stash Git `stash@{0}` mentre veniva mantenuta la versione
  online più completa.
- Aggiunta una schermata di avvio con illustrazione SVG, barra animata e
  dissolvenza dopo l'avvio della chat; resta visibile durante il caricamento.
  La schermata rispetta `prefers-reduced-motion`.
- Script Inno Setup: `installer/LightChat.iss`. Installer Windows:
  `releases/LightChat-Setup.exe` (x64, comprende `lightchat.exe` e il bootstrapper
  Microsoft WebView2). WebView2 può scaricare il runtime durante l'installazione
  se non è già presente; l'installer non è firmato digitalmente.
- Eseguito il build `cargo build --release --locked --features tauri/custom-protocol`;
  eseguibile risultante: `client/src-tauri/target/release/lightchat.exe`.
- Verifiche sulla versione integrata: `npm ci` (211 pacchetti, 0 vulnerabilità),
  `npm run check`, `npm test` (9 test), `npm run build`, `cargo check --locked`,
  `cargo test --locked` (95 test fra libreria/binario), API
  `cargo test --locked` (16 test) e compilazione Inno Setup 6.7.3: tutte
  completate con successo. Rimangono warning Rust `dead_code` e warning npm
  sull'install script di esbuild e su dipendenze deprecate.
- Prova browser con Tauri simulato: immagine caricata e schermata visibile
  mentre `chat_open` resta in attesa; schermata rimossa quando la connessione
  risulta pronta. Non è una prova con due client reali. Voce, screen share e
  recupero online fra due PC restano da verificare con credenziali/host e due
  dispositivi reali, come precisato nella sezione precedente.
- L'integrazione e l'installer sono stati pubblicati su GitHub con il commit
  `f7c38dd` (`main`), senza force push.

## Follow-up — redesign dell'interfaccia e condivisione a 60 FPS

- File modificati: `client/frontend/src/features/lightchat/LightChatApp.tsx`,
  `components/{BottomBar,ChannelColumn,ChatArea,Dialogs,ServerOverview,ServerRail,ThreadPanel}.tsx`,
  `logic.ts`, `store.tsx`, `types.ts`, `client/frontend/src/styles.css`,
  `client/frontend/tests/logic.test.mjs`, `client/src-tauri/src/video/mod.rs`,
  `skills/lightchat-performance/SKILL.md` e `skills/lightchat-livekit/SKILL.md`.
- La UI desktop ora usa un selettore orizzontale degli spazi, un pannello canali
  con superficie arrotondata, una palette teal/mint e un dock chiamata separato
  dal profilo. Le azioni esistenti di server, canali, chat, thread e impostazioni
  restano collegate agli stessi comandi e allo stesso store.
- L'impostazione FPS offre 15/30/60, conserva il valore in `localStorage` e mantiene il default a 30. La cattura
Rust usa intervalli frazionari per 60 frame/s e imposta
`VideoEncoding.max_framerate` secondo la versione
  LiveKit bloccata (0.9.7), mantenendo i bitrate calcolati dai preset screenshare.
- Il tetto attuale è 1080p e 1920 px sul lato lungo. “60 FPS” è un limite
  richiesto all'encoder, non una garanzia: DesktopCapturer, codifica, CPU e rete
  possono ridurre il rate effettivo. La preview JPEG ricevuta dalla UI resta
  intenzionalmente limitata a 5 FPS / 1280 px e non è un flusso video a 60 FPS.
- La verifica browser ha confermato il rendering del nuovo layout, la selezione
  degli spazi e la persistenza visibile dell'opzione 60 FPS dopo chiusura e
  riapertura delle impostazioni. Non equivale a una prova Tauri/LiveKit.
- Verifiche finali: `npm run check` superato; `npm test` superato (10/10);
  `npm run build` superato; `cargo check --locked` superato; `cargo test --locked`
  superato (42 test libreria + 55 binario).
- Build release superata:
  `cargo build --release --locked --features tauri/custom-protocol`.
- Eseguibile Windows aggiornato: `C:\lctarget\release\lightchat.exe`
  (39.625.728 byte). La build segnala warning `dead_code` preesistenti; Vite
  segnala un bundle JavaScript da 500,83 kB, ma termina con successo.
- `cargo fmt -- --check` non è pulito per differenze di formattazione già
  presenti in altri file Rust (`build.rs`, `audio/mod.rs`, `chat.rs`, ecc.);
  non è stata applicata una riformattazione di massa fuori scope.
- Installer Inno Setup non rigenerato in questo follow-up: `ISCC.exe` non è
  disponibile nel PATH/percorso standard di questa macchina; l'installer già
  presente non include il redesign e va ricostruito prima di distribuirlo.
- Le prove con condivisione reale e misura FPS/CPU/RAM su Windows, invio a un
  secondo PC e ricezione della traccia non sono state eseguite in questo ambiente.

## Audit completo — 2026-12-20

Controllo di tutto il codice (client Rust, API, contratti UI, compose/Docker,
packaging) con verifica di compilazione/test di entrambi i crate Rust. Nessun
contratto UI↔backend rotto: nessun `invoke` della UI senza handler registrato
(`screen_share_status` e `chat_history` sono registrati ma non invocati dalla UI
attuale: innocui).

### Bug corretto in questo audit (backend)

- **Typing perduto in modalità cloud**: con archivio online i pacchetti LiveKit
  di chat venivano ignorati del tutto (l'API è autorevole per
  messaggi/reazioni/thread via poll snapshot), ma anche `Typing` — che non è
  persistibile — veniva scartato. Ora `accept_livekit_chat_event` accetta
  `ChatEvent::Typing` anche in cloud; messaggi/reazioni/thread restano
  ignorati su LiveKit e arrivano dall'API. Test:
  `cloud_mode_still_accepts_typing_over_livekit`.
  File: `client/src-tauri/src/chat.rs`.
- Verificato che il limite share a 60 FPS della UI era già supportato dal
  backend committato (`MAX_FPS = 60`, `normalize_fps`); aggiunto il test
  `share_fps_clamps_to_supported_range` a presidio del contratto.
  File: `client/src-tauri/src/video/mod.rs` (solo test).

### Verifiche eseguite in questo audit

| Comando | Esito |
|---|---|
| `npm run check` (frontend, sola lettura) | ✅ |
| `npm test` (frontend) | ✅ 12/12 |
| `cargo test --locked` client | ✅ lib + bin, inclusi i due nuovi test |
| `server/api`: `cargo test --locked` | ✅ 16/16 |
| `cargo build --release --locked --features tauri/custom-protocol` | ✅ exit 0 in 4m22s — eseguibile aggiornato `C:\lctarget\release\lightchat.exe` (include il fix typing; l'installer in `releases/` va comunque rigenerato con il frontend corrente) |

Docker Desktop non era in esecuzione durante l'audit (`docker compose ps`
fallisce la connessione al daemon), quindi nessuna prova runtime con server.

### Errori/limiti rimasti (in ordine di impatto per un uso reale a due)

1. **Identità non persistita (UI)**: `identity` è generata a ogni avvio
   (`store.tsx`, `useState(() => "lc-" + uid())`, nessun salvataggio in
   localStorage). Conseguenza: dopo un riavvio le proprie reazioni passate
   compaiono come di un altro utente e il toggle reazione riparte da zero.
   Fix lato UI (non toccato qui: altra AI attiva sul frontend): persistere
   l'identità in localStorage.
2. **Nessun account**: in cloud esiste un unico codice condiviso (≥32 caratteri)
   che dà accesso a tutto il workspace e permette di chiedere token per
   qualsiasi identità/room. Adatto a due amici che si fidano, non a un
   servizio pubblico. Chiavi LiveKit/Postgres restano correttamene solo server.
3. **Compose locale non basta per l'online**: `server/docker-compose.yml`
   avvia solo LiveKit+Redis+Postgres (nessun servizio API, password Postgres
   di default, porte 5432/6379 pubblicate). Per Internet seguire
   `README_BETA_ONLINE.md` (API in container separato, Postgres su rete
   privata, Caddy HTTPS, LiveKit Cloud o VPS). Il `Dockerfile` API va
   costruito **dalla root del repo** (`docker build -f server/api/Dockerfile .`),
   come documentato; con contesto `server/api` fallisce per il path del
   protocollo condiviso.
4. **Modalità LAN semplice (gratis, stesso WiFi)**: sul PC host
   `docker compose up -d` (Docker Desktop avviato) + firewall aperto su
   TCP 7880/7881 e UDP 50000–50100; entrambi i client con
   `serverUrl=ws://IP-LAN-HOST:7880` e campi archivio online vuoti (modalità
   locale, token di sviluppo incorporati). Il PC host deve restare acceso;
   la storia non è durevole come in cloud (solo peer online + cache locale).
   `use_external_ip: false` in `livekit.yaml` va bene in LAN, non dietro NAT
   Internet senza ripensare rete/TURN.
5. **Funzioni assenti come prodotto** (non bug): modifica/eliminazione
   messaggi, allegati/file, messaggi diretti, ruoli/permessi/moderazione,
   videocamera (solo screen share; anteprime remote JPEG ~5 FPS, non video
   nativo), audio di sistema nella share, stato/profilo condivisi oltre al
   nome, notifiche di sistema, deep-link `lightchat://` registrato nel SO
   (l'invito si incolla a mano), aggiornamenti automatici (installer non
   firmato: possibile avviso SmartScreen).
6. **Release da rigenerare**: `releases/LightChat-Setup.exe` (19/12) non
   include le modifiche frontend non ancora committate nel working tree né il
   fix typing di questo audit: ricostruire installer/exe prima di mandarlo
   all'amico.

### Hosting consigliato per due persone

- **Stessa casa/rete**: percorso LAN al punto 4 (zero costi, PC sempre acceso).
- **PC in case diverse**: percorso `README_BETA_ONLINE.md` — VPS Linux +
  dominio + Caddy HTTPS davanti all'API, Postgres in rete privata, LiveKit
  Cloud (verificare quote/costi prima di attivare) oppure LiveKit
  self-hosted sul VPS con porte UDP/media e `wss://` configurati
  consapevolmente. In entrambi i client: Impostazioni → Connessione →
  API URL `https://<dominio>` + stesso codice di accesso ≥32 caratteri,
  `serverUrl` vuoto in modalità online.
  Il profilo resta a 30 FPS per default; la scelta 60 FPS può aumentare CPU e
  banda e non è stata profilata rispetto al budget.
