//! LightChat - client desktop (Tauri 2). M1: voice call 1:1 via LiveKit locale.
//!
//! # Stima risorse complessive (stime, da misurare sul target reale)
//!
//! - RAM: ~80-120 MB totali (WebView di sistema ~60-90 MB + libwebrtc ~15-25 MB + audio ~2 MB).
//! - CPU: ~2-4% di un core in chiamata; ~0% a riposo.
//!
//! # Priorita' dei thread
//!
//! - Audio I/O (cpal): REALTIME, impostato nei thread dedicati in `audio`.
//! - Tutto il resto (thread UI/main e worker tokio): BELOW_NORMAL.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod chat;
mod net;

use audio::{apply_thread_priority, AudioThreadPriority};
use net::CallSession;
use tauri::State;
use tokio::sync::Mutex;

/// Stato condiviso dell'app: l'eventuale chiamata in corso.
struct AppState {
    session: Mutex<Option<CallSession>>,
    chat: Mutex<Option<chat::ChatConnection>>,
}

/// Comando `join_room`: entra nella `room` come `identity`/`name` e avvia l'audio.
///
/// Ritorna un errore testuale se si e' gia' in chiamata o se la connessione fallisce.
#[tauri::command]
async fn join_room(
    state: State<'_, AppState>,
    room: String,
    identity: String,
    name: String,
) -> Result<(), String> {
    let mut guard = state.session.lock().await;
    if guard.is_some() {
        return Err("gia' connesso a una room".into());
    }
    let session = CallSession::connect(&identity, &name, &room)
        .await
        .map_err(|e| e.to_string())?;
    *guard = Some(session);
    Ok(())
}

/// Comando `leave_room`: chiude la chiamata in corso. Non fa nulla se non si e' connessi.
#[tauri::command]
async fn leave_room(state: State<'_, AppState>) -> Result<(), String> {
    let session = state.session.lock().await.take();
    if let Some(s) = session {
        s.disconnect().await;
    }
    Ok(())
}

/// Comando `set_muted`: attiva/disattiva il muto del microfono.
#[tauri::command]
async fn set_muted(state: State<'_, AppState>, muted: bool) -> Result<(), String> {
    let guard = state.session.lock().await;
    match guard.as_ref() {
        Some(s) => {
            s.set_muted(muted);
            Ok(())
        }
        None => Err("nessuna chiamata attiva".into()),
    }
}

/// Attiva o disattiva l’ascolto della chiamata.
#[tauri::command]
async fn set_deafened(state: State<'_, AppState>, deafened: bool) -> Result<(), String> {
    let guard = state.session.lock().await;
    match guard.as_ref() {
        Some(session) => {
            session.set_deafened(deafened);
            Ok(())
        }
        None => Err("nessuna chiamata attiva".into()),
    }
}

/// Returns participants in the active voice room.
#[tauri::command]
async fn voice_status(state: State<'_, AppState>) -> Result<Vec<net::VoicePeer>, String> {
    let guard = state.session.lock().await;
    Ok(guard.as_ref().map(CallSession::participants).unwrap_or_default())
}


/// Opens a text channel without starting the microphone.
#[tauri::command]
async fn chat_open(state: State<'_, AppState>, room: String, identity: String, name: String) -> Result<(), String> {
    let mut guard = state.chat.lock().await;
    if let Some(old) = guard.take() { old.close().await; }
    *guard = Some(chat::ChatConnection::connect(room, identity, name).await?);
    Ok(())
}
/// Sends a message to the currently open text channel.
#[tauri::command]
async fn chat_send(state: State<'_, AppState>, id: String, text: String, reply_to: Option<String>) -> Result<chat::Message, String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.send(id, text, reply_to).await,
        None => Err("Nessun canale testuale connesso".into()),
    }
}
/// Reads incoming messages for the open text channel.
#[tauri::command]
async fn chat_poll(state: State<'_, AppState>) -> Result<(Vec<chat::Message>, bool), String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.poll(),
        None => Ok((Vec::new(), false)),
    }
}

fn run() -> Result<(), String> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    // Il thread principale (UI) gira a BELOW_NORMAL.
    if let Err(e) = apply_thread_priority(AudioThreadPriority::BelowNormal) {
        log::debug!("priorita' thread principale non modificata: {e}");
    }

    // Runtime tokio dedicato con worker a BELOW_NORMAL, registrato come runtime di Tauri.
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .thread_name("lightchat-rt")
        .enable_all()
        .on_thread_start(|| {
            if let Err(e) = apply_thread_priority(AudioThreadPriority::BelowNormal) {
                log::debug!("priorita' worker non modificata: {e}");
            }
        })
        .build()
        .map_err(|e| format!("creazione runtime tokio: {e}"))?;
    tauri::async_runtime::set(runtime.handle().clone());

    tauri::Builder::default()
        .manage(AppState {
            session: Mutex::new(None),
            chat: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![join_room, leave_room, set_muted, set_deafened, voice_status, chat_open, chat_send, chat_poll])
        .run(tauri::generate_context!())
        .map_err(|e| format!("errore Tauri: {e}"))?;

    // Il runtime deve restare vivo fino alla chiusura dell'app.
    drop(runtime);
    Ok(())
}

fn main() {
    if let Err(e) = run() {
        eprintln!("LightChat: {e}");
        std::process::exit(1);
    }
}
