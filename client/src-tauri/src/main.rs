//! INTERLUDE - client desktop (Tauri 2). Voice calls use LiveKit.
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
mod cloud;
mod directory;
mod logging;
mod net;
mod protocol;
mod video;

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use audio::{apply_thread_priority, list_devices, AudioControls, AudioDevice, AudioThreadPriority};
use net::CallSession;
use tauri::State;
use tokio::sync::Mutex;

/// Stato condiviso dell'app: l'eventuale chiamata in corso.
struct AppState {
    session: Arc<Mutex<Option<CallSession>>>,
    chat: Arc<Mutex<Option<chat::ChatConnection>>>,
    audio: AudioControls,
    screen: Arc<Mutex<Option<video::ScreenShareSession>>>,
    /// Generazione dell'ultima richiesta `chat_open`: una connessione che
    /// finisce in ritardo non deve sovrascrivere quella più recente.
    chat_generation: AtomicU64,
}

/// Comando `join_room`: entra nella `room` come `identity`/`name` e avvia l'audio.
///
/// Argomento opzionale `serverUrl` (contratto con la UI): `None`/vuoto =
/// `ws://localhost:7880`; altrimenti URL `ws://`/`wss://` completo del server
/// LiveKit. La connessione ha timeout di 10 s; lo stato condiviso non resta
/// bloccato durante l'attesa.
///
/// Ritorna un errore testuale se si e' gia' in chiamata o se la connessione fallisce.
#[tauri::command]
async fn join_room(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    room: String,
    identity: String,
    name: String,
    input_device: Option<String>,
    output_device: Option<String>,
    server_url: Option<String>,
    api_url: Option<String>,
    access_code: Option<String>,
    member_identity: Option<String>,
    direct_token: Option<String>,
) -> Result<(), String> {
    {
        let guard = state.session.lock().await;
        if guard.is_some() {
            return Err("gia' connesso a una room".into());
        }
    }
    let cloud = cloud::CloudClient::from_optional(api_url.as_deref(), access_code.as_deref())?;
    let cloud = match (cloud, direct_token.as_deref()) {
        (Some(client), Some(token)) => Some(client.for_direct(
            member_identity.as_deref().unwrap_or(&identity),
            token,
        )),
        (None, Some(_)) => return Err("Configura l'API online per entrare nella chat privata".into()),
        (client, None) => client,
    };
    let session = CallSession::connect(
        app,
        &identity,
        &name,
        &room,
        state.audio.clone(),
        input_device.as_deref().unwrap_or(""),
        output_device.as_deref().unwrap_or(""),
        server_url.as_deref(),
        cloud,
    )
    .await
    .map_err(|e| e.to_string())?;
    let mut guard = state.session.lock().await;
    if guard.is_some() {
        drop(guard);
        // Un join concorrente ha vinto la gara: libera questa sessione.
        session.disconnect().await;
        return Err("gia' connesso a una room".into());
    }
    *guard = Some(session);
    Ok(())
}

/// Comando `leave_room`: chiude la chiamata in corso. Non fa nulla se non si e' connessi.
#[tauri::command]
async fn leave_room(state: State<'_, AppState>) -> Result<(), String> {
    let screen_result = {
        let mut screen_guard = state.screen.lock().await;
        match screen_guard.take() {
            Some(screen) => screen.stop().await.map_err(|e| e.to_string()),
            None => Ok(()),
        }
    };
    let session = state.session.lock().await.take();
    if let Some(s) = session {
        s.disconnect().await;
    }
    screen_result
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

/// Lists available microphones and output devices.
#[tauri::command]
fn audio_devices() -> Result<Vec<AudioDevice>, String> {
    list_devices().map_err(|e| e.to_string())
}

/// Sets the local microphone gain (0-200%).
#[tauri::command]
fn audio_set_input_volume(state: State<'_, AppState>, percent: u32) -> Result<(), String> {
    state.audio.set_input_volume(percent);
    Ok(())
}

/// Sets the remote playback volume (0-200%).
#[tauri::command]
fn audio_set_output_volume(state: State<'_, AppState>, percent: u32) -> Result<(), String> {
    state.audio.set_output_volume(percent);
    Ok(())
}

/// Returns the current microphone level (0-100%).
#[tauri::command]
async fn audio_input_level(state: State<'_, AppState>) -> Result<u32, String> {
    Ok(state.audio.input_level())
}

/// Enables or disables push-to-talk.
#[tauri::command]
fn audio_set_push_to_talk(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    state.audio.set_push_to_talk(enabled);
    Ok(())
}

/// Signals that the push-to-talk key is pressed or released.
#[tauri::command]
async fn audio_set_ptt_active(state: State<'_, AppState>, active: bool) -> Result<(), String> {
    // La cattura audio usa lo stesso AudioControls condiviso con la sessione:
    // aggiornare i controlli e' sufficiente, non serve un secondo stato.
    state.audio.set_ptt_active(active);
    Ok(())
}

/// Sets the playback volume of a single participant (0-200%).
#[tauri::command]
async fn audio_set_peer_volume(
    state: State<'_, AppState>,
    identity: String,
    percent: u32,
) -> Result<(), String> {
    let guard = state.session.lock().await;
    match guard.as_ref() {
        Some(session) => {
            session.set_peer_volume(&identity, percent);
            Ok(())
        }
        None => Err("nessuna chiamata attiva".into()),
    }
}

/// Elenca le sorgenti di condivisione disponibili (schermi o finestre).
#[tauri::command]
fn screen_share_sources(kind: String) -> Result<Vec<video::ShareSource>, String> {
    video::list_sources(&kind).map_err(|e| e.to_string())
}

/// Avvia la condivisione schermo nella chiamata vocale attiva.
#[tauri::command]
async fn start_screen_share(
    state: State<'_, AppState>,
    source_id: String,
    kind: String,
    label: String,
    fps: Option<u32>,
    max_height: Option<u32>,
) -> Result<video::ShareStatus, String> {
    let mut screen_guard = state.screen.lock().await;
    if screen_guard.is_some() {
        return Err("condivisione schermo gia' attiva".into());
    }
    let room = {
        let session_guard = state.session.lock().await;
        session_guard
            .as_ref()
            .ok_or_else(|| "nessuna chiamata attiva".to_string())?
            .room()
    };
    let kind = video::ShareKind::parse(&kind).map_err(|e| e.to_string())?;
    let session = video::ScreenShareSession::start(
        room,
        &source_id,
        kind,
        label,
        fps.unwrap_or(15),
        max_height.unwrap_or(1080),
    )
    .await
    .map_err(|e| e.to_string())?;
    let status = session.status();
    let finished = session.finished_signal();
    let track_sid = session.track_sid();
    *screen_guard = Some(session);
    let screen_state = Arc::clone(&state.screen);
    tokio::spawn(async move {
        while !finished.load(std::sync::atomic::Ordering::Acquire) {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        let mut guard = screen_state.lock().await;
        let is_current = guard
            .as_ref()
            .map(|session| session.track_sid() == track_sid)
            .unwrap_or(false);
        if is_current {
            if let Some(session) = guard.take() {
                if let Err(_error) = session.stop().await {
                    log::warn!("chiusura automatica condivisione schermo fallita");
                }
            }
        }
    });
    Ok(status)
}

/// Ferma la condivisione schermo attiva (nessun errore se già ferma).
#[tauri::command]
async fn stop_screen_share(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.screen.lock().await;
    if let Some(session) = guard.take() {
        session.stop().await.map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Stato della condivisione schermo locale.
#[tauri::command]
async fn screen_share_status(state: State<'_, AppState>) -> Result<video::ShareStatus, String> {
    let guard = state.screen.lock().await;
    Ok(guard.as_ref().map(|s| s.status()).unwrap_or_default())
}

/// Opens a text channel without starting the microphone.
///
/// Argomento opzionale `serverUrl`: `None`/vuoto = `ws://localhost:7880`,
/// altrimenti URL `ws://`/`wss://` del server LiveKit (stesso contratto di
/// `join_room`). La connessione avviene **senza tenere il lock dello stato**:
/// timeout effettivo di 10 s lato backend, e una generazione crescente
/// impedisce a una richiesta superata (cambio canale rapido, doppio Riprova)
/// di sovrascrivere la connessione più recente quando finisce in ritardo.
#[tauri::command]
async fn chat_open(
    state: State<'_, AppState>,
    room: String,
    identity: String,
    name: String,
    server_url: Option<String>,
    api_url: Option<String>,
    access_code: Option<String>,
    direct_token: Option<String>,
) -> Result<(), String> {
    let cloud = cloud::CloudClient::from_optional(api_url.as_deref(), access_code.as_deref())?;
    let cloud = match (cloud, direct_token.as_deref()) {
        (Some(client), Some(token)) => Some(client.for_direct(&identity, token)),
        (None, Some(_)) => return Err("Configura l'API online per aprire la chat privata".into()),
        (client, None) => client,
    };
    let generation = state.chat_generation.fetch_add(1, Ordering::SeqCst) + 1;
    // Libera subito la connessione precedente senza bloccare lo stato sulla
    // sua chiusura: la chiusura avviene in un task dedicato.
    let previous = state.chat.lock().await.take();
    if let Some(old) = previous {
        tokio::spawn(async move {
            old.close().await;
        });
    }
    let connection = chat::ChatConnection::connect_with_options(
        room,
        identity,
        name,
        server_url.as_deref(),
        cloud,
    )
    .await?;
    if generation != state.chat_generation.load(Ordering::SeqCst) {
        connection.close().await;
        return Err("Connessione annullata: il canale è cambiato".into());
    }
    let mut guard = state.chat.lock().await;
    if generation != state.chat_generation.load(Ordering::SeqCst) {
        drop(guard);
        connection.close().await;
        return Err("Connessione annullata: il canale è cambiato".into());
    }
    let previous = guard.replace(connection);
    drop(guard);
    if let Some(old) = previous {
        tokio::spawn(async move {
            old.close().await;
        });
    }
    Ok(())
}

fn online_client(api_url: Option<&str>, access_code: Option<&str>) -> Result<cloud::CloudClient, String> {
    cloud::CloudClient::from_optional(api_url, access_code)?
        .ok_or_else(|| "Configura indirizzo API e codice di accesso prima di creare una chat privata".into())
}

/// Creates a private conversation and a single-use invitation for one friend.
#[tauri::command]
async fn direct_create(
    identity: String,
    name: String,
    peer_name: String,
    api_url: Option<String>,
    access_code: Option<String>,
) -> Result<cloud::DirectRoomCreated, String> {
    online_client(api_url.as_deref(), access_code.as_deref())?
        .create_direct_room(&identity, &name, &peer_name)
        .await
}

/// Accepts a single-use private conversation invitation.
#[tauri::command]
async fn direct_accept(
    room: String,
    invite_code: String,
    identity: String,
    name: String,
    api_url: Option<String>,
    access_code: Option<String>,
) -> Result<cloud::DirectRoomAccepted, String> {
    online_client(api_url.as_deref(), access_code.as_deref())?
        .accept_direct_room(&room, &invite_code, &identity, &name)
        .await
}

/// Closes the text channel when the active server has no text room.
#[tauri::command]
async fn chat_close(state: State<'_, AppState>) -> Result<(), String> {
    state.chat_generation.fetch_add(1, Ordering::SeqCst);
    let previous = state.chat.lock().await.take();
    if let Some(connection) = previous {
        connection.close().await;
    }
    Ok(())
}

/// Sends a message to the currently open text channel.
#[tauri::command]
async fn chat_send(
    state: State<'_, AppState>,
    id: String,
    text: String,
    reply_to: Option<String>,
    reply_preview: Option<protocol::ReplyPreview>,
) -> Result<protocol::Message, String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.send(id, text, reply_to, reply_preview).await,
        None => Err("Nessun canale testuale connesso".into()),
    }
}

/// Adds or removes a shared reaction on a message.
#[tauri::command]
async fn chat_react(
    state: State<'_, AppState>,
    message_id: String,
    emoji: String,
    remove: bool,
) -> Result<(), String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.react(message_id, emoji, remove).await,
        None => Err("Nessun canale testuale connesso".into()),
    }
}

/// Publishes a shared reply in a message thread.
#[tauri::command]
async fn chat_thread_reply(
    state: State<'_, AppState>,
    root_id: String,
    reply_id: String,
    text: String,
) -> Result<(), String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.send_thread_reply(root_id, reply_id, text).await,
        None => Err("Nessun canale testuale connesso".into()),
    }
}

/// Broadcasts the local typing indicator.
#[tauri::command]
async fn chat_typing(state: State<'_, AppState>, active: bool) -> Result<(), String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.set_typing(active).await,
        None => Ok(()),
    }
}

/// Asks other participants for the chat and directory history after a reconnect.
#[tauri::command]
async fn chat_sync(state: State<'_, AppState>) -> Result<(), String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.request_sync().await,
        None => Ok(()),
    }
}

/// Returns the local chat history, useful after switching channels.
#[tauri::command]
async fn chat_history(state: State<'_, AppState>) -> Result<Vec<protocol::Message>, String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => Ok(chat.history().await),
        None => Ok(Vec::new()),
    }
}

/// Creates or updates a server in the shared directory.
#[tauri::command]
async fn chat_upsert_server(
    state: State<'_, AppState>,
    server: protocol::ServerInfo,
) -> Result<(), String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.upsert_server(server).await,
        None => Err("Nessun canale testuale connesso".into()),
    }
}

/// Creates or updates a channel in the shared directory.
#[tauri::command]
async fn chat_upsert_channel(
    state: State<'_, AppState>,
    channel: protocol::ChannelInfo,
) -> Result<(), String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.upsert_channel(channel).await,
        None => Err("Nessun canale testuale connesso".into()),
    }
}

/// Shares an invite code with the other participants.
#[tauri::command]
async fn chat_invite(state: State<'_, AppState>, invite: protocol::InviteCode) -> Result<(), String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.send_invite(invite).await,
        None => Err("Nessun canale testuale connesso".into()),
    }
}

/// Reads pending chat, typing, directory and invite updates for the UI.
#[tauri::command]
async fn chat_poll(state: State<'_, AppState>) -> Result<chat::ChatUpdate, String> {
    let guard = state.chat.lock().await;
    match guard.as_ref() {
        Some(chat) => chat.poll().await,
        None => Ok(chat::ChatUpdate {
            messages: Vec::new(),
            typing: Vec::new(),
            servers: Vec::new(),
            invites: Vec::new(),
            connected: false,
            revision: 0,
            cloud_enabled: false,
            cloud_connected: false,
        }),
    }
}

fn run() -> Result<(), String> {
    match logging::init() {
        Ok(path) => eprintln!("Log INTERLUDE: {}", path.display()),
        Err(error) => {
            let _ = env_logger::Builder::from_env(
                env_logger::Env::default().default_filter_or("info"),
            )
            .try_init();
            eprintln!("Log su file non disponibile: {error}");
        }
    }
    log::info!("app.start version={}", env!("CARGO_PKG_VERSION"));

    // Il thread principale (UI) gira a BELOW_NORMAL.
    if apply_thread_priority(AudioThreadPriority::BelowNormal).is_err() {
        log::debug!("priorita' thread principale non modificata");
    }

    // Runtime tokio dedicato con worker a BELOW_NORMAL, registrato come runtime di Tauri.
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .thread_name("lightchat-rt")
        .enable_all()
        .on_thread_start(|| {
            if apply_thread_priority(AudioThreadPriority::BelowNormal).is_err() {
                log::debug!("priorita' worker non modificata");
            }
        })
        .build()
        .map_err(|e| format!("creazione runtime tokio: {e}"))?;
    tauri::async_runtime::set(runtime.handle().clone());

    let session = Arc::new(Mutex::new(None));
    let chat = Arc::new(Mutex::new(None));
    let screen = Arc::new(Mutex::new(None));
    let app_result = tauri::Builder::default()
        .manage(AppState {
            session: Arc::clone(&session),
            chat: Arc::clone(&chat),
            audio: AudioControls::default(),
            screen: Arc::clone(&screen),
            chat_generation: AtomicU64::new(0),
        })
        .invoke_handler(tauri::generate_handler![
            join_room,
            leave_room,
            set_muted,
            set_deafened,
            voice_status,
            audio_devices,
            audio_set_input_volume,
            audio_set_output_volume,
            audio_input_level,
            audio_set_push_to_talk,
            audio_set_ptt_active,
            audio_set_peer_volume,
            screen_share_sources,
            start_screen_share,
            stop_screen_share,
            screen_share_status,
            chat_open,
            chat_close,
            direct_create,
            direct_accept,
            chat_send,
            chat_react,
            chat_thread_reply,
            chat_typing,
            chat_sync,
            chat_history,
            chat_upsert_server,
            chat_upsert_channel,
            chat_invite,
            chat_poll,
        ])
        .run(tauri::generate_context!());

    runtime.block_on(async {
        if let Some(screen_share) = screen.lock().await.take() {
            if let Err(_error) = screen_share.stop().await {
                log::warn!("chiusura condivisione schermo fallita");
            }
        }
        if let Some(session) = session.lock().await.take() {
            session.disconnect().await;
        }
        if let Some(chat) = chat.lock().await.take() {
            chat.close().await;
        }
    });
    drop(runtime);
    app_result.map_err(|e| format!("errore Tauri: {e}"))
}

fn main() {
    if let Err(e) = run() {
        eprintln!("INTERLUDE: {e}");
        std::process::exit(1);
    }
}
