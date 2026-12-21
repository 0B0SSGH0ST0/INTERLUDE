# Prompt per progettare e implementare il sito INTERLUDE

Incolla il prompt seguente in un agente AI con accesso completo al repository. L'agente deve prima leggere il codice e la documentazione presenti e poi consegnare un sito funzionante, coerente con l'app desktop.

---

## PROMPT

Lavora sul repository pubblico del progetto INTERLUDE:

**https://github.com/0B0SSGH0ST0/INTERLUDE**

Hai accesso ai file del repository. Non basarti solo su questa descrizione: esamina prima `README.md`, `README_BETA_ONLINE.md`, `docs/`, `client/frontend/`, `client/src-tauri/`, workflow GitHub Actions e configurazione release. Se il repository o un percorso è diverso, verifica lo stato effettivo e documenta la differenza. Non inventare funzioni o risultati di test.

### Obiettivo

Progetta e implementa il sito ufficiale di INTERLUDE: un sito web pubblico, responsive e accessibile che spieghi l'app desktop, permetta di capire se la beta è adatta al visitatore e porti a scaricare una build verificabile o alle istruzioni corrette. Il sito è un prodotto distinto dal client desktop: non deve fingere di poter avviare Tauri, accedere a microfono/schermo o effettuare chiamate dal browser.

Prima di scrivere codice, restituisci una breve ricognizione dell'architettura web esistente e una proposta di struttura/pagine. Poi implementa senza fermarti alla sola bozza, a meno che serva davvero una decisione che non si può dedurre dal repository.

### Descrizione verificabile del prodotto

INTERLUDE è un'app desktop Windows costruita con Tauri 2, Rust, React e LiveKit. Offre un'interfaccia per spazi/server, canali testuali e vocali, messaggi, cronologia, reazioni, thread e indicatori di digitazione. Include chat dirette/private con inviti personali, voce in tempo reale con dispositivi audio, mute, deafen e push-to-talk, e condivisione schermo. L'API online usa PostgreSQL per conservare i dati condivisi. Impostazioni e disponibilità concreta delle singole azioni vanno confermate nel codice attuale prima di essere presentate sul sito.

Questa è una beta tecnica, non un servizio pubblico maturo. La documentazione segnala prove end-to-end ancora mancanti: chiamate e condivisione schermo reali tra due PC, test su VM/servizi online, collaudo installazione/aggiornamento/disinstallazione e raccolta log sul campo. Spiega questi limiti chiaramente e non dichiarare l'app “pronta”, “sicura”, “privata end-to-end” o “verificata tra amici” senza prove e fonti nel repository.

### Pagine e contenuti richiesti

Organizza il sito con una navigazione semplice. Implementa almeno:

1. **Home**: proposta di valore comprensibile in pochi secondi, logo/nome, CTA per scaricare o consultare la beta, panoramica delle funzioni reali e indicazione visibile che è una beta.
2. **Funzioni**: spazi e canali, chat e messaggi, chat private/inviti, voce, controlli audio, condivisione schermo e impostazioni. Per ciascuna descrivi ciò che il codice supporta e segnala le parti non ancora verificate sul campo.
3. **Download**: Windows x64, requisiti, istruzioni passo-passo, provenienza file, versione/data, SHA-256 e differenza tra installer e binario portatile quando disponibili. Non collegare un artefatto Actions temporaneo come se fosse un download stabile. Prima controlla le release GitHub e le workflow correnti; usa l'ultima release pubblicata solo se esiste davvero. Se non c'è una release stabile, mostra una CTA onesta verso le istruzioni/Actions e specifica che l'artefatto può scadere o richiedere accesso. Non inventare hash, versione o link.
4. **Guida rapida**: installazione, primo avvio, configurazione API/codice di accesso/LiveKit quando necessaria, creazione dello spazio e inviti, prova chat/voce/schermo, gestione dei problemi. Non esporre chiavi, secret, codici condivisi o dati di test.
5. **Stato beta e problemi noti**: elenco aggiornato da `docs/BETA_AUDIT_WINDOWS.md` e `README_BETA_ONLINE.md`, distinguendo test automatici passati da prove manuali mancanti. Indica come segnalare un problema e quali log sanitizzati servono; avvisa di non inviare token, codici, inviti o segreti.
6. **Privacy e sicurezza**: spiega in linguaggio semplice dati locali e dati conservati dall'API/PostgreSQL, ruolo di LiveKit, credenziali/inviti, log e limiti. Non promettere cifratura end-to-end se non implementata. Se la policy/privacy non è definita, crea una pagina provvisoria chiaramente etichettata e ricava ogni affermazione dal codice; non inventare un'entità legale o contatti.
7. **Supporto**: collegamento a GitHub Issues/discussioni solo se abilitate e verificate, più istruzioni su come scrivere una segnalazione utile.

### Identità visiva

Segui l'identità di INTERLUDE già usata nell'app: nero profondo, spazio e nebulose discrete, testo perlato, accenti lavanda/viola e logo orbitale. Riusa le risorse reali del repository, in particolare `client/frontend/public/interlude-logo.png`, se presente e adatto. Non ridisegnare o sostituire il logo con testo finto.

Il risultato deve sembrare un sito di un prodotto desktop, non una schermata Discord copiata e non una web app che simula l'app. Usa una griglia editoriale pulita, gerarchia tipografica leggibile, sezioni ariose e CTA chiare. Animazioni stellari leggere e decorative, con fallback `prefers-reduced-motion`; evita canvas o effetti pesanti se non necessari. Non lasciare il puntatore nascosto o alterare menu contestuali, selezione testo, comportamento del browser o tasti standard sul sito.

### Requisiti tecnici

- Prima individua stack, scripts e convenzioni già presenti. Riutilizzali se sono adatti; non creare una seconda toolchain inutilmente.
- Mantieni il sito separato dal bundle Tauri desktop, salvo architettura esistente esplicita. Non cambiare flussi vocali, database o protocollo dell'app per costruire la landing.
- Se manca un'area web dedicata, proponi/crea una cartella chiara (per esempio `website/`) con istruzioni di avvio e build.
- Responsive da 320 px a desktop, navigazione da tastiera, focus visibile, titoli semantici, contrasto leggibile e alt text utili.
- SEO di base: title, description, Open Graph senza immagini/link inesistenti, icona se disponibile, URL canonico solo se verificato.
- Evita analytics e cookie non necessari. Se aggiungi telemetria, fermati e proponi prima la scelta; non raccogli dati personali senza spiegazione.
- Non includere secret, token, `.env`, URL locali o credenziali nei bundle, commit, screenshot o log.
- Evita dipendenze nuove se una soluzione semplice nello stack esistente basta. Per ogni nuova dipendenza spiega il motivo.
- Non fare commit, push o deploy senza una richiesta esplicita dell'utente.

### Verifiche e consegna

Esegui le verifiche pertinenti già previste dal progetto e, per il sito, almeno installazione riproducibile, type-check/lint/test se disponibili e build di produzione. Non dire che un comando è passato se non l'hai eseguito. Prova le pagine principali a larghezze mobile e desktop, verifica i collegamenti di download e repository, e controlla che non ci siano errori in console. Se non puoi eseguire browser o verificare una release remota, dichiaralo.

Al termine consegna:

- file creati/modificati e scelta della struttura;
- comandi esatti per avvio e build;
- verifiche eseguite con esito;
- fonti nel repository usate per le descrizioni;
- parti di prodotto o hosting ancora non verificate;
- qualsiasi informazione non disponibile che il proprietario deve fornire (per esempio dominio, contatto supporto o policy legale).

Fai una revisione critica prima di concludere: elimina CTA che non funzionano, affermazioni non dimostrate, link segnaposto presentati come reali e istruzioni che invitano a distribuire secret.

---
