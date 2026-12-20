# INTERLUDE — distribuzione Windows x64

## Eseguibile portatile

- [interlude-windows-x64.exe](interlude-windows-x64.exe) — eseguibile portatile; richiede Microsoft Edge WebView2 Runtime già presente.

Build portatile generata dal codice INTERLUDE aggiornato con Rust release e Tauri 2.

SHA-256 app portatile: `678978A25F68B9D0A5787CC503110E48ADCAD3D8F6B1C1A9F23FCD44A58D3300`

Per chat e chiamate online serve un'istanza API/LiveKit raggiungibile e configurata, come descritto in [README_BETA_ONLINE.md](../README_BETA_ONLINE.md).

## Installer

La workflow GitHub Actions [.github/workflows/windows-desktop.yml](../.github/workflows/windows-desktop.yml) compila l’app e l’installer NSIS aggiornati su un runner Windows. Scarica l’artefatto `INTERLUDE-Windows-x64` dall’ultima esecuzione riuscita nella pagina [Actions](https://github.com/0B0SSGH0ST0/INTERLUDE/actions). Gli artefatti Actions restano disponibili per 30 giorni.
