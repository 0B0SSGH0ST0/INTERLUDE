# LightChat — incarico OpenCode

Lavora direttamente sul progetto LightChat e completa la parte Rust/Tauri. Implementa e verifica le funzioni mancanti. L’interfaccia viene aggiornata in parallelo da un’altra persona o AI.

## Contesto e confini

- Progetto Windows principale `C:\Users\colom\Documents\Progetto predefinito\LightChat`.
- Leggi `AGENTS.md`, poi il codice effettivo in `client/src-tauri/src/` e i contratti usati da `client/frontend/src/features/lightchat/store.tsx`, `types.ts` e `components/ScreenSharePanel.tsx`.
- Usa `C:\Users\colom\Desktop\poject\src\features lightchat` come riferimento visivo quando disponibile. È un prototipo con dati dimostrativi, quindi realizza le funzionalità reali nel client desktop.
- Modifica `client/src-tauri/src/**`. Tocca `Cargo.toml`, `Cargo.lock` o `build.rs` solo se necessario, spiegando ogni nuova dipendenza. Non modificare `client/frontend/**`, `server/**` o `shared/proto/**`.
- Sono già presenti modifiche non committate di più persone. Conservale. Evita reset, pulizie distruttive, commit e push. Se lavori in una copia diversa, concorda prima come riportare le modifiche senza sovrascrivere l’interfaccia.

## Lavoro da completare

1. **Avvio e comandi desktop**
   - Controlla che i comandi Tauri dichiarati siano implementati e registrati. Allinea nomi, argomenti camelCase e risultati a `store.tsx` e `types.ts`.
   - Correggi gli errori effettivi di compilazione e di esecuzione. Rendi leggibili gli errori restituiti alla UI.
   - Mantieni la compatibilità con i dati già salvati dove possibile.

2. **Server, canali e chat**
   - Completa la directory dei server e dei canali con ID e nomi room stabili. Un cambio di pagina o una riconnessione non deve sovrascrivere modifiche ricevute da altri client.
   - Verifica `chat_open`, `chat_poll`, `chat_sync`, `chat_send`, `chat_react`, `chat_thread_reply`, `chat_typing`, `chat_upsert_server`, `chat_upsert_channel` e `chat_invite` con i tipi effettivi della UI.
   - Gestisci sincronizzazione di messaggi, modifiche alle reazioni e risposte ai thread anche per messaggi già presenti. Evita duplicati. Conserva sul dispositivo directory e cronologia utili dopo un riavvio, se possibile con l’architettura attuale.
   - Documenta i limiti della cronologia tra dispositivi quando tutti sono offline. Per una persistenza condivisa che richieda un servizio aggiuntivo, descrivi cosa manca nel report.

3. **Voce e impostazioni audio**
   - Verifica ingresso e uscita reali, cambio dispositivo al rientro, volume microfono e ascolto, mute, deafen, push-to-talk, livello microfono e volume per partecipante.
   - Collega i comandi esistenti alle sessioni attive. Gestisci uscita, riconnessione e rilascio delle risorse. Verifica gli errori quando un dispositivo non è disponibile.
   - Rispetta le regole di `AGENTS.md`, inclusi test per i nuovi moduli e assenza di `unwrap()` in produzione.

4. **Condivisione schermo**
   - Completa elenco sorgenti, avvio, arresto e stato dei comandi `screen_share_sources`, `start_screen_share`, `stop_screen_share` e `screen_share_status`. Usa le firme richieste dalla UI esistente.
   - Completa la ricezione delle tracce video remote. La UI ascolta gli eventi globali Tauri `lightchat-screen-frame` e `lightchat-screen-ended`.
   - `lightchat-screen-frame` deve avere un payload JSON con `trackSid`, `participantIdentity`, `participantName`, `dataUrl`. `dataUrl` è un JPEG in formato `data:image/jpeg;base64,...`.
   - `lightchat-screen-ended` deve avere il payload `{ "trackSid": "..." }`. Emettilo quando la traccia termina, viene rimossa o la sessione si chiude.
   - Limita il ritmo degli aggiornamenti della sola anteprima remota per contenere l’uso di CPU e memoria. Libera i task e le risorse quando si esce dalla chiamata. Se ritieni necessario un contratto diverso, documentalo subito nel report per chi aggiorna la UI.

## Verifiche e consegna

- Esegui `cargo check --locked` e `cargo test --locked` in `client/src-tauri`. Se possibile esegui anche `cargo build --release --locked --features tauri/custom-protocol`.
- Su questo PC le compilazioni precedenti hanno usato `vcvars64.bat` di Visual Studio Build Tools e `CARGO_TARGET_DIR=C:\lctarget`. Riutilizza l’ambiente disponibile senza cancellare dati di altri processi.
- Aggiungi test mirati per le logiche modificate. Se hai accesso a due client e al server LiveKit locale, prova chat, voce e condivisione. Indica esattamente quali prove sono state eseguite.
- Scrivi `OPENCODE_BACKEND_REPORT.md` con file modificati, comandi eseguiti ed esiti, limiti rimasti e qualsiasi modifica richiesta all’interfaccia. Non dichiarare superata una prova che non hai eseguito.
- Porta avanti il lavoro fino a un risultato verificabile. Se una parte resta bloccata, completa le altre e riporta il motivo preciso.
