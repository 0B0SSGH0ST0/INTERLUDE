# Consegna per completare la beta LightChat

## Stato e verifiche da ripetere

Il client Windows usa React, Tauri e Rust. LiveKit gestisce audio e schermo. L’API in `server/api/` usa PostgreSQL per la cronologia condivisa in modalità online. Il frontend attuale è in `client/frontend/`. La guida di hosting è [README_BETA_ONLINE.md](../README_BETA_ONLINE.md).

Il redesign e il limite di cattura 15/30/60 FPS sono presenti nel codice. L’anteprima remota viene ancora inviata alla UI come JPEG fino a 5 FPS. L’audio di sistema durante la condivisione non è disponibile. Il report precedente non dimostra una chiamata reale fra due PC su reti diverse. Le prestazioni effettive e l’installazione della nuova versione richiedono una prova dedicata.

## Prompt da passare all’altra AI

Apri il repository LightChat e leggi `AGENTS.md`, `README.md`, `README_BETA_ONLINE.md` e questo documento. Controlla `git status` e conserva le modifiche locali. Parti dal codice esistente. Completa la beta Windows per due persone su reti diverse e documenta ciò che riesci a verificare.

1. Verifica prima frontend, client Rust e API con i rispettivi test e build bloccati ai lockfile. Correggi i problemi riproducibili, aggiungendo test per le correzioni. Registra i comandi e gli esiti.
2. Ricostruisci l’eseguibile Windows e gli installer distribuiti a partire dallo stesso commit e dal frontend aggiornato. Controlla che l’installer avvii la versione appena costruita su una macchina Windows pulita. Indica versione, data e percorso degli artefatti.
3. Esegui una prova con due client reali e un’istanza LiveKit/API/PostgreSQL raggiungibile da entrambe le reti. Verifica creazione dei server e canali, inviti, messaggi, thread, reazioni e recupero dopo il riavvio dell’API. Verifica anche chiamata bidirezionale, dispositivi, mute, deafen, PTT, volume individuale e rientro dopo una disconnessione.
4. Verifica la condivisione di schermo e finestra in entrambe le direzioni. Misura gli FPS ricevuti e risolvi il limite della preview a 5 FPS se l’obiettivo è la visione fluida. Verifica le opzioni 15/30/60 FPS su cattura e ricezione. L’audio di sistema è ancora assente, quindi implementalo se rientra nella beta oppure indica chiaramente il limite.
5. Misura CPU, RAM e banda a riposo, in chiamata e durante lo share. Riporta hardware e metodo. Controlla anche avvio senza server, timeout, riconnessione, passaggio rapido tra canali, notifiche e impostazioni che devono produrre effetti reali.
6. Aggiorna le guide Windows e di hosting con i passaggi provati per Milano e Monza, inclusi avvio e ripristino dei dati. Elimina soltanto file dimostrabilmente inutilizzati. Rispetta i limiti di modifica in `AGENTS.md` e non pubblicare modifiche senza autorizzazione.

Concludi con file modificati, test riusciti, percorsi degli installer, limiti rimasti e prove non eseguite. Se mancano secondo PC, servizi o dispositivi, lascia istruzioni riproducibili e non dichiarare superata la prova.

## Ultima verifica locale

- 2026-12-19: frontend `check`, 11 test e build completati. La build segnala un bundle JavaScript minificato sopra 500 kB.
- Client Rust: `cargo check --locked` e `cargo test --locked` completati usando `LK_CUSTOM_WEBRTC` con il pacchetto Windows x64 verificato; 97 test passati. Restano avvisi `dead_code`.
- API: 16 test passati con `cargo test --locked --manifest-path server/api/Cargo.toml`.
- Release Windows e bundle Tauri NSIS creati con `cargo tauri build --ci --bundles nsis -- --locked`. L’eseguibile è `client/src-tauri/target/release/lightchat.exe`.
- Inno Setup 7.1.1, scaricato dal sito ufficiale e con firma Authenticode valida, ha generato `client/src-tauri/target/release/bundle/inno/LightChat-Setup.exe`. Il bootstrapper WebView2 incluso ha firma Microsoft valida.
- Gli artefatti sotto `releases/` erano già modificati localmente e non sono stati sovrascritti. Nessun commit o push effettuato.
- La prova d’installazione su Windows pulito e la prova reale LiveKit/API/PostgreSQL con due client non sono state eseguite. L’anteprima visuale frontend è stata controllata in browser a 390 e 1024 px e con entrambi i temi; non verifica i servizi desktop.
- Inno Setup 7.1.1 mostra l’avviso “Non-commercial use only”: verificare la licenza prima di una distribuzione commerciale.
- Verificare anche la riapertura di un’area online con cache vuota e l’ingresso tramite invito, controllando che lo stato condiviso rimanga coerente dopo un aggiornamento o riavvio.
