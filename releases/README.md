# Build Windows corrente

`lightchat-windows-x64.exe` è l'app desktop Windows x64 compilata dal commit `bc02011` il 20 dicembre 2026.

SHA-256: `6A1A603D0C657D32FC53291859B24E13220FF6DD796CDE367E9466F3C9CAA1A1`

Per avviarla serve Microsoft Edge WebView2 Runtime. La connessione alle chat online richiede anche un'istanza API/LiveKit configurata.

I file `LightChat-Setup.exe` e `LightChat_0.1.0_x64-setup.exe` sono installer precedenti, creati il 19 dicembre 2026, e non corrispondono al commit corrente. La rigenerazione dell'installer si è fermata con errore di rilocazione DLL in `makensis`; per provare le modifiche correnti usa `lightchat-windows-x64.exe`.
