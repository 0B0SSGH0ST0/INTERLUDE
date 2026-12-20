# INTERLUDE — distribuzione Windows x64

## Eseguibile portatile

- [interlude-windows-x64.exe](interlude-windows-x64.exe) — eseguibile portatile; richiede Microsoft Edge WebView2 Runtime già presente.

Build generata il 20 dicembre 2026 dal codice aggiornato INTERLUDE con Rust release e Tauri 2.

SHA-256 app portatile: `CE21F3B4F7263FC8DF39338AAE3C015C8B3AB80B33791087D4D6F1AFE3CA7171`

Per chat e chiamate online serve un'istanza API/LiveKit raggiungibile e configurata, come descritto in [README_BETA_ONLINE.md](../README_BETA_ONLINE.md).

## Installer

Gli installer precedenti sono stati rimossi perché non corrispondono a questa build. La creazione locale dell'installer NSIS è bloccata da Windows con `ERROR_ILLEGAL_DLL_RELOCATION` quando avvia `makensis.exe`. La workflow GitHub Actions [.github/workflows/windows-desktop.yml](../.github/workflows/windows-desktop.yml) compila l'installer su un runner Windows e pubblica l'artefatto `INTERLUDE-Windows-x64` nella pagina [Actions](https://github.com/0B0SSGH0ST0/LightChat/actions) dopo il push su `main`.
