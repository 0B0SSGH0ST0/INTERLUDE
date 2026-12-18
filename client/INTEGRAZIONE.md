# LightChat desktop

L’interfaccia React è integrata nel client Tauri. La chat usa una stanza LiveKit dedicata a ogni canale testuale. La voce usa una stanza separata per ogni canale vocale.

## Avvio su Windows

Servono Docker Desktop, Rust, Node.js 20.19 o successivo (oppure 22.12 o successivo) e la CLI di Tauri 2.

Da PowerShell, nella cartella del progetto, avvia il server esistente.

```powershell
cd C:\Users\colom\Desktop\LightChat
docker compose -f server/docker-compose.yml up -d
```

Installa l’interfaccia e avvia l’app in sviluppo.

```powershell
cd C:\Users\colom\Desktop\LightChat\client
npm --prefix frontend ci
cargo tauri dev
```

Se il comando `cargo tauri` non è disponibile, installa la CLI con `cargo install tauri-cli --version "^2" --locked` e riprova.

## Prova locale

Apri due istanze del client sullo stesso computer. Imposta un nome diverso nel profilo di ciascuna. Invia un messaggio nel canale `general` e poi entra nel canale `voice` da entrambe le istanze. Usa cuffie per evitare eco. Per evitare che due avvii di sviluppo usino la stessa porta, puoi creare un eseguibile autonomo.

```powershell
cd C:\Users\colom\Desktop\LightChat\client
npm --prefix frontend run build
cd src-tauri
cargo build --locked --features tauri/custom-protocol
```

L’eseguibile si trova in `src-tauri\target\debug\lightchat.exe` rispetto alla cartella `client`. Per la versione ottimizzata aggiungi `--release` al comando di compilazione. In quel caso il file si trova in `src-tauri\target\release\lightchat.exe`.

## Verifiche e limiti

```powershell
cd C:\Users\colom\Desktop\LightChat\client
npm --prefix frontend run check
cd src-tauri
cargo test --locked
```

La connessione è impostata su `localhost:7880`. Il client è pensato per la prova sullo stesso computer. I messaggi ricevuti vengono conservati localmente su ciascun client. Server e canali creati nell’interfaccia sono salvati sul dispositivo. Thread e reazioni restano locali. Inviti tramite link, condivisione schermo e volume individuale non sono ancora disponibili. Le impostazioni avanzate del prototipo non modificano i dispositivi audio. Il client usa i dispositivi predefiniti del sistema.

L’interfaccia usa React e Vite per la finestra desktop. Le librerie Radix e Lucide forniscono controlli e icone. Il nuovo collegamento Rust riutilizza le dipendenze LiveKit e Serde già presenti. L’utilizzo effettivo di RAM e CPU va misurato durante una chiamata.
