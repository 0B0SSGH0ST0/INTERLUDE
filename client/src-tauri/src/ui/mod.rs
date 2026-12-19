//! UI components (Tauri webview)

/// Placeholder for UI commands.
/// The actual UI is HTML/CSS/JS served by Tauri's asset system.
/// This module exposes commands that the frontend JS calls via `invoke()`.

#[tauri::command]
pub async fn get_servers() -> Result<Vec<String>, String> {
    // TODO: M1 — return list of servers from SQLite
    Ok(vec!["default".to_string()])
}

#[tauri::command]
pub async fn get_channels(_server: String) -> Result<Vec<String>, String> {
    // TODO: M1 — return channels for a server
    Ok(vec!["general".to_string(), "voice".to_string()])
}   