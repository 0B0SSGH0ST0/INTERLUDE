//! Chat testuale condivisa: messaggi, reazioni, thread, indicatore di scrittura
//! e risincronizzazione trasportati come data packet LiveKit.
//!
//! Lo stato locale è la cache della cronologia. In modalità online l'API
//! PostgreSQL è autorevole; LiveKit trasporta aggiornamenti in tempo reale.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use livekit::id::ParticipantIdentity;
use livekit::{ConnectionState, DataPacket, Room, RoomEvent};
use serde::Serialize;
use tokio::sync::Mutex;
use tokio::task::JoinHandle;

use crate::cloud::{CloudClient, CloudSnapshot};
use crate::directory::DirectoryState;
use crate::net::{connect_room, generate_token, resolve_server_url};
use crate::protocol::{
    apply_chat_event, merge_messages, validate_identity, validate_text, valid_thread_reply,
    ChatEvent, DirectoryEvent, Envelope, InviteCode, Message, ReplyPreview, ServerInfo, ThreadReply,
    CHAT_TOPIC, CHAT_VERSION, DIRECTORY_TOPIC, DIRECTORY_VERSION, MAX_PACKET_BYTES,
};

/// Finestra di validità di un indicatore "sta scrivendo", in millisecondi.
const TYPING_TTL_MS: u64 = 4_000;
/// Intervallo minimo tra due packet `Typing` pubblicati, in millisecondi.
const TYPING_THROTTLE_MS: u64 = 1_000;
/// Numero massimo di messaggi inclusi in uno snapshot di sincronizzazione.
const MAX_SNAPSHOT_MESSAGES: usize = 40;
/// Margine riservato nell'envelope per versione, identità e campi fissi.
const ENVELOPE_OVERHEAD_BYTES: usize = 512;
static EVENT_ID_COUNTER: AtomicU64 = AtomicU64::new(1);
const CLOUD_INITIALIZATION_TIMEOUT_SECS: u64 = 8;

/// Stato interno del canale testuale.
#[derive(Default)]
struct ChatState {
    messages: Vec<Message>,
    /// Identità -> timestamp UNIX ms dell'ultimo evento `Typing` ricevuto.
    typing: HashMap<String, u64>,
    /// Directory condivisa di server, canali e inviti.
    directory: DirectoryState,
    revision: u64,
    sent_revision: u64,
    connected: bool,
    typing_sent_ms: u64,
    typing_sent_active: bool,
    cloud_enabled: bool,
    cloud_connected: bool,
    cloud_revision: u64,
}

/// Snapshot restituito al frontend da `chat_poll`.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatUpdate {
    /// Cronologia completa; vuota se non è cambiata dall'ultimo poll.
    pub messages: Vec<Message>,
    /// Identità che stanno scrivendo; vuota se non è cambiata.
    pub typing: Vec<String>,
    /// Server condivisi; vuoti se non sono cambiati.
    pub servers: Vec<ServerInfo>,
    /// Inviti ricevuti; vuoti se non sono cambiati.
    pub invites: Vec<InviteCode>,
    /// Stato corrente della connessione LiveKit.
    pub connected: bool,
    /// Numero di revisione, incrementato a ogni cambio di stato.
    pub revision: u64,
    /// True quando la directory/chat usano l'archivio applicativo.
    pub cloud_enabled: bool,
    /// Stato dell'ultima comunicazione con l'archivio applicativo.
    pub cloud_connected: bool,
}

/// Connessione al canale testuale LiveKit.
pub struct ChatConnection {
    room: Arc<Room>,
    room_name: String,
    identity: String,
    name: String,
    state: Arc<Mutex<ChatState>>,
    events: JoinHandle<()>,
    cloud_events: Option<JoinHandle<()>>,
    cloud: Option<CloudClient>,
}

/// Timestamp UNIX corrente in millisecondi; `0` se l'orologio è precedente all'epoca.
fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Incrementa la revisione dello stato.
fn bump(state: &mut ChatState) {
    state.revision = state.revision.wrapping_add(1);
}

fn apply_cloud_snapshot(state: &mut ChatState, snapshot: CloudSnapshot) {
    let before_messages = state.messages.clone();
    let before_directory = state.directory.clone();
    state.messages = snapshot.messages;
    state.directory.replace_snapshot(snapshot.servers, snapshot.invites);
    state.cloud_revision = snapshot.revision;
    let changed = state.messages != before_messages || state.directory != before_directory;
    let status_changed = !state.cloud_connected;
    state.cloud_connected = true;
    if changed || status_changed {
        bump(state);
    }
}

fn set_cloud_connection(state: &mut ChatState, connected: bool) {
    if state.cloud_connected != connected {
        state.cloud_connected = connected;
        bump(state);
    }
}

fn new_event_id(identity: &str) -> String {
    let identity: String = identity.chars().take(80).collect();
    let sequence = EVENT_ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{identity}-{}-{sequence}", now_ms())
}

/// Rimuove gli indicatori di scrittura scaduti. Ritorna `true` se lo stato è cambiato.
fn prune_typing(state: &mut ChatState, now: u64) -> bool {
    let before = state.typing.len();
    state
        .typing
        .retain(|_, ts| now.saturating_sub(*ts) <= TYPING_TTL_MS);
    state.typing.len() != before
}

/// Prepara uno snapshot che rientri nel limite di dimensione del data packet.
fn snapshot_messages(all: &[Message]) -> Vec<Message> {
    let start = all.len().saturating_sub(MAX_SNAPSHOT_MESSAGES);
    let limit = MAX_PACKET_BYTES.saturating_sub(ENVELOPE_OVERHEAD_BYTES);
    let mut out: Vec<Message> = Vec::new();
    for message in &all[start..] {
        let mut candidate = out.clone();
        candidate.push(message.clone());
        match serde_json::to_vec(&candidate) {
            Ok(bytes) if bytes.len() <= limit => out = candidate,
            _ => break,
        }
    }
    out
}

/// Pubblica un evento serializzato sul room, opzionalmente verso un solo partecipante.
async fn publish<T: Serialize>(
    room: &Room,
    identity: &str,
    name: &str,
    topic: &str,
    version: u8,
    event: T,
    target: Option<&str>,
) -> Result<(), String> {
    let envelope = Envelope {
        v: version,
        from: identity.to_owned(),
        name: name.to_owned(),
        event,
    };
    let payload = serde_json::to_vec(&envelope).map_err(|e| e.to_string())?;
    if payload.len() > MAX_PACKET_BYTES {
        return Err("Pacchetto troppo grande".into());
    }
    let destination_identities = target
        .map(|id| vec![ParticipantIdentity::from(id)])
        .unwrap_or_default();
    room.local_participant()
        .publish_data(DataPacket {
            payload,
            topic: Some(topic.into()),
            reliable: true,
            destination_identities,
        })
        .await
        .map_err(|e| e.to_string())
}

/// Pubblica un evento chat sul canale corrente.
async fn publish_chat(
    room: &Room,
    identity: &str,
    name: &str,
    event: ChatEvent,
    target: Option<&str>,
) -> Result<(), String> {
    publish(
        room,
        identity,
        name,
        CHAT_TOPIC,
        CHAT_VERSION,
        event,
        target,
    )
    .await
}

/// Pubblica un evento directory sul canale corrente.
async fn publish_directory(
    room: &Room,
    identity: &str,
    name: &str,
    event: DirectoryEvent,
    target: Option<&str>,
) -> Result<(), String> {
    publish(
        room,
        identity,
        name,
        DIRECTORY_TOPIC,
        DIRECTORY_VERSION,
        event,
        target,
    )
    .await
}

/// Chiede agli altri partecipanti sia la cronologia sia la directory corrente.
async fn publish_sync_requests(room: &Room, identity: &str, name: &str) -> Result<(), String> {
    publish_chat(
        room,
        identity,
        name,
        ChatEvent::SyncRequest {
            requester: identity.to_owned(),
        },
        None,
    )
    .await?;
    publish_directory(
        room,
        identity,
        name,
        DirectoryEvent::RequestSnapshot {
            requester: identity.to_owned(),
        },
        None,
    )
    .await
}

/// In modalità cloud i pacchetti LiveKit di chat sono ignorati (l'API è
/// autorevole per messaggi/reazioni/thread), tranne `Typing`: non è
/// persistibile e deve continuare a viaggiare in tempo reale su LiveKit.
fn accept_livekit_chat_event(cloud_enabled: bool, event: &ChatEvent) -> bool {
    !cloud_enabled || matches!(event, ChatEvent::Typing { .. })
}

/// Applica un evento ricevuto allo stato locale.
///
/// Ritorna un evento da pubblicare in risposta (usato da `SyncRequest`).
fn apply_incoming(
    state: &mut ChatState,
    from: &str,
    self_identity: &str,
    event: ChatEvent,
) -> Option<ChatEvent> {
    match event {
        ChatEvent::Message { message } => {
            let author = message.author_id.clone();
            if apply_chat_event(&mut state.messages, &ChatEvent::Message { message }) {
                state.typing.remove(&author);
                bump(state);
            }
            None
        }
        ChatEvent::Reaction { .. } => {
            if apply_chat_event(&mut state.messages, &event) {
                bump(state);
            }
            None
        }
        ChatEvent::ThreadReply { .. } => {
            if apply_chat_event(&mut state.messages, &event) {
                bump(state);
            }
            None
        }
        ChatEvent::Typing { active } => {
            if active {
                state.typing.insert(from.to_owned(), now_ms());
            } else {
                state.typing.remove(from);
            }
            bump(state);
            None
        }
        ChatEvent::SyncRequest { requester } => {
            if requester == self_identity || state.messages.is_empty() {
                return None;
            }
            Some(ChatEvent::SyncSnapshot {
                requester,
                messages: snapshot_messages(&state.messages),
            })
        }
        ChatEvent::SyncSnapshot {
            requester,
            messages,
        } => {
            if requester == self_identity {
                let merged = merge_messages(&state.messages, &messages);
                if merged != state.messages {
                    state.messages = merged;
                    bump(state);
                }
            }
            None
        }
    }
}

impl ChatConnection {
    /// Si connette al canale testuale e avvia il loop degli eventi LiveKit.
    ///
    /// # Errors
    /// Ritorna un messaggio testuale se identità, token o connessione non sono validi.
    /// Si connette al canale testuale su `server_url` (contratto `serverUrl`
    /// della UI: `None`/vuoto = localhost, altrimenti URL `ws://`/`wss://`).
    ///
    /// La connessione ha un timeout effettivo (`net::CONNECT_TIMEOUT`, 10 s):
    /// allo scadere l'operazione viene interrotta e viene restituito un errore
    /// leggibile, senza lasciare risorse appese.
    ///
    /// # Errors
    /// Ritorna un messaggio testuale se identità, URL server, token o
    /// connessione non sono validi o se la connessione va in timeout.
    pub async fn connect_with_url(
        room_name: String,
        identity: String,
        name: String,
        server_url: Option<&str>,
    ) -> Result<Self, String> {
        Self::connect_with_options(room_name, identity, name, server_url, None).await
    }

    /// Connects to LiveKit and optionally loads durable state from the online API.
    pub async fn connect_with_options(
        room_name: String,
        identity: String,
        name: String,
        server_url: Option<&str>,
        cloud: Option<CloudClient>,
    ) -> Result<Self, String> {
        if !validate_identity(&identity, &name) || room_name.trim().is_empty() {
            return Err("Parametri di connessione non validi".into());
        }
        let (server_url, token, initial_snapshot) = if let Some(client) = cloud.as_ref() {
            let initialize = async {
                let credentials = client
                    .livekit_credentials(&identity, &name, &room_name)
                    .await?;
                let snapshot = client.snapshot(&room_name, None).await?;
                Ok::<_, String>((credentials.livekit_url, credentials.token, snapshot))
            };
            tokio::time::timeout(
                std::time::Duration::from_secs(CLOUD_INITIALIZATION_TIMEOUT_SECS),
                initialize,
            )
            .await
            .map_err(|_| {
                format!(
                    "Servizio online non raggiungibile entro {CLOUD_INITIALIZATION_TIMEOUT_SECS} secondi"
                )
            })??
        } else {
            (
                resolve_server_url(server_url).map_err(|e| e.to_string())?,
                generate_token(&identity, &name, &room_name).map_err(|e| e.to_string())?,
                None,
            )
        };
        let (room, mut events) = connect_room(&server_url, &token)
            .await
            .map_err(|e| e.to_string())?;
        let room = Arc::new(room);
        let mut initial_state = ChatState {
            revision: u64::from(cloud.is_some()),
            connected: true,
            cloud_enabled: cloud.is_some(),
            cloud_connected: cloud.is_some(),
            ..Default::default()
        };
        if let Some(snapshot) = initial_snapshot {
            apply_cloud_snapshot(&mut initial_state, snapshot);
        }
        let state = Arc::new(Mutex::new(initial_state));

        let loop_state = Arc::clone(&state);
        let loop_room = Arc::clone(&room);
        let loop_identity = identity.clone();
        let loop_name = name.clone();
        let events = tokio::spawn(async move {
            while let Some(event) = events.recv().await {
                match event {
                    RoomEvent::DataReceived { payload, topic, .. }
                        if topic.as_deref() == Some(CHAT_TOPIC) =>
                    {
                        if payload.len() > MAX_PACKET_BYTES {
                            continue;
                        }
                        let envelope: Envelope<ChatEvent> = match serde_json::from_slice(&payload) {
                            Ok(e) => e,
                            Err(_) => continue,
                        };
                        if envelope.v == 0
                            || envelope.v > CHAT_VERSION
                            || envelope.from.len() > 128
                            || envelope.name.chars().count() > 128
                            || envelope.from == loop_identity
                        {
                            continue;
                        }
                        let cloud_enabled = loop_state.lock().await.cloud_enabled;
                        if !accept_livekit_chat_event(cloud_enabled, &envelope.event) {
                            continue;
                        }
                        let response = {
                            let mut guard = loop_state.lock().await;
                            apply_incoming(
                                &mut guard,
                                &envelope.from,
                                &loop_identity,
                                envelope.event,
                            )
                        };
                        if let Some(event) = response {
                            if let Err(e) = publish_chat(
                                &loop_room,
                                &loop_identity,
                                &loop_name,
                                event,
                                Some(&envelope.from),
                            )
                            .await
                            {
                                log::warn!("risposta sync chat fallita: {e}");
                            }
                        }
                    }
                    RoomEvent::DataReceived { payload, topic, .. }
                        if topic.as_deref() == Some(DIRECTORY_TOPIC) =>
                    {
                        if loop_state.lock().await.cloud_enabled {
                            continue;
                        }
                        if payload.len() > MAX_PACKET_BYTES {
                            continue;
                        }
                        let envelope: Envelope<DirectoryEvent> =
                            match serde_json::from_slice(&payload) {
                                Ok(e) => e,
                                Err(_) => continue,
                            };
                        if envelope.v == 0
                            || envelope.v > DIRECTORY_VERSION
                            || envelope.from.len() > 128
                            || envelope.name.chars().count() > 128
                            || envelope.from == loop_identity
                        {
                            continue;
                        }
                        let response = {
                            let mut guard = loop_state.lock().await;
                            let before = guard.directory.clone();
                            let response =
                                guard.directory.apply(&envelope.from, &loop_identity, &envelope.event);
                            if guard.directory != before {
                                bump(&mut guard);
                            }
                            response
                        };
                        if let Some(event) = response {
                            if let Err(e) = publish_directory(
                                &loop_room,
                                &loop_identity,
                                &loop_name,
                                event,
                                Some(&envelope.from),
                            )
                            .await
                            {
                                log::warn!("risposta sync directory fallita: {e}");
                            }
                        }
                    }
                    RoomEvent::ConnectionStateChanged(ConnectionState::Connected)
                    | RoomEvent::Reconnected => {
                        {
                            let mut guard = loop_state.lock().await;
                            if !guard.connected {
                                guard.connected = true;
                                bump(&mut guard);
                            }
                        }
                        if let Err(e) =
                            publish_sync_requests(&loop_room, &loop_identity, &loop_name).await
                        {
                            log::warn!("richiesta sync chat/directory fallita: {e}");
                        }
                    }
                    RoomEvent::ConnectionStateChanged(
                        ConnectionState::Reconnecting | ConnectionState::Disconnected,
                    )
                    | RoomEvent::Reconnecting => {
                        let mut guard = loop_state.lock().await;
                        if guard.connected {
                            guard.connected = false;
                            bump(&mut guard);
                        }
                    }
                    RoomEvent::Disconnected { .. } => {
                        let mut guard = loop_state.lock().await;
                        if guard.connected {
                            guard.connected = false;
                            bump(&mut guard);
                        }
                        // Non terminare il loop: l'SDK può riconnettere da
                        // solo (Reconnected -> nuova SyncRequest). Il loop
                        // finisce quando il canale eventi si chiude.
                    }
                    _ => {}
                }
            }
            let mut guard = loop_state.lock().await;
            if guard.connected {
                guard.connected = false;
                bump(&mut guard);
            }
        });

        let cloud_events = cloud.as_ref().map(|client| {
            let client = client.clone();
            let cloud_state = Arc::clone(&state);
            let room_name = room_name.clone();
            tokio::spawn(async move {
                loop {
                    let revision = cloud_state.lock().await.cloud_revision;
                    match client.snapshot(&room_name, Some(revision)).await {
                        Ok(Some(snapshot)) => {
                            let mut guard = cloud_state.lock().await;
                            apply_cloud_snapshot(&mut guard, snapshot);
                        }
                        Ok(None) => {
                            let mut guard = cloud_state.lock().await;
                            set_cloud_connection(&mut guard, true);
                        }
                        Err(error) => {
                            log::debug!("poll archivio online fallito: {error}");
                            let mut guard = cloud_state.lock().await;
                            set_cloud_connection(&mut guard, false);
                        }
                    }
                    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
                }
            })
        });

        Ok(Self {
            room,
            room_name,
            identity,
            name,
            state,
            events,
            cloud_events,
            cloud,
        })
    }

    async fn persist_chat_event(&self, event: &ChatEvent) -> Result<Option<u64>, String> {
        let Some(cloud) = self.cloud.as_ref() else {
            return Ok(None);
        };
        let revision = cloud
            .persist_chat(&new_event_id(&self.identity), &self.room_name, event)
            .await?;
        self.record_cloud_revision(revision).await;
        Ok(Some(revision))
    }

    async fn persist_directory_event(
        &self,
        event: &DirectoryEvent,
    ) -> Result<Option<u64>, String> {
        let Some(cloud) = self.cloud.as_ref() else {
            return Ok(None);
        };
        let revision = cloud
            .persist_directory(&new_event_id(&self.identity), &self.room_name, event)
            .await?;
        self.record_cloud_revision(revision).await;
        Ok(Some(revision))
    }

    async fn record_cloud_revision(&self, revision: u64) {
        let mut guard = self.state.lock().await;
        if revision > guard.cloud_revision {
            guard.cloud_revision = revision;
        }
        set_cloud_connection(&mut guard, true);
    }

    async fn publish_chat_event(&self, event: ChatEvent, persisted: bool) -> Result<(), String> {
        match publish_chat(&self.room, &self.identity, &self.name, event, None).await {
            Ok(()) => Ok(()),
            Err(error) if persisted => {
                log::warn!("evento chat salvato ma broadcast LiveKit fallito: {error}");
                Ok(())
            }
            Err(error) => Err(error),
        }
    }

    async fn publish_directory_event(
        &self,
        event: DirectoryEvent,
        persisted: bool,
    ) -> Result<(), String> {
        match publish_directory(&self.room, &self.identity, &self.name, event, None).await {
            Ok(()) => Ok(()),
            Err(error) if persisted => {
                log::warn!("directory salvata ma broadcast LiveKit fallito: {error}");
                Ok(())
            }
            Err(error) => Err(error),
        }
    }

    /// Pubblica un messaggio e restituisce la copia locale da mostrare.
    ///
    /// # Errors
    /// Ritorna un errore se testo, id o anteprima non rispettano i limiti.
    pub async fn send(
        &self,
        id: String,
        text: String,
        reply_to: Option<String>,
        reply_preview: Option<ReplyPreview>,
    ) -> Result<Message, String> {
        let text = text.trim().to_owned();
        if !validate_text(&text, &id)
            || reply_to.as_ref().map_or(false, |id| id.len() > 128)
            || reply_preview.as_ref().map_or(false, |p| {
                p.author_name.chars().count() > 128 || p.text.chars().count() > 128
            })
        {
            return Err("Il messaggio deve contenere da 1 a 4000 caratteri".into());
        }
        let message = Message {
            id,
            author_id: self.identity.clone(),
            author_name: self.name.clone(),
            text,
            timestamp_ms: now_ms(),
            reply_to,
            reply_preview,
            reactions: Vec::new(),
            thread: Vec::new(),
        };
        let event = ChatEvent::Message {
            message: message.clone(),
        };
        let persisted = self.persist_chat_event(&event).await?.is_some();
        if !persisted {
            publish_chat(&self.room, &self.identity, &self.name, event.clone(), None).await?;
        }
        {
            let mut guard = self.state.lock().await;
            if apply_chat_event(&mut guard.messages, &event) {
                bump(&mut guard);
            }
        }
        if persisted {
            self.publish_chat_event(event, true).await?;
        }
        Ok(message)
    }

    /// Aggiunge o rimuove una reazione a un messaggio condiviso.
    ///
    /// # Errors
    /// Ritorna un errore se gli identificativi o l'emoji non sono validi.
    pub async fn react(
        &self,
        message_id: String,
        emoji: String,
        remove: bool,
    ) -> Result<(), String> {
        if message_id.is_empty()
            || message_id.len() > 128
            || emoji.is_empty()
            || emoji.chars().count() > 8
        {
            return Err("Reazione non valida".into());
        }
        let event = ChatEvent::Reaction {
            message_id,
            emoji,
            actor_id: self.identity.clone(),
            remove,
        };
        let persisted = self.persist_chat_event(&event).await?.is_some();
        if !persisted {
            publish_chat(&self.room, &self.identity, &self.name, event.clone(), None).await?;
        }
        let mut guard = self.state.lock().await;
        if apply_chat_event(&mut guard.messages, &event) {
            bump(&mut guard);
        }
        drop(guard);
        if persisted {
            self.publish_chat_event(event, true).await?;
        }
        Ok(())
    }

    /// Pubblica una risposta condivisa in un thread.
    ///
    /// # Errors
    /// Ritorna un errore se l'id del messaggio radice o il testo non sono validi.
    pub async fn send_thread_reply(
        &self,
        root_id: String,
        reply_id: String,
        text: String,
    ) -> Result<(), String> {
        let text = text.trim().to_owned();
        if root_id.is_empty()
            || root_id.len() > 128
            || reply_id.is_empty()
            || reply_id.len() > 128
            || !validate_text(&text, &root_id)
        {
            return Err("Risposta non valida".into());
        }
        let reply = ThreadReply {
            id: reply_id,
            author_id: self.identity.clone(),
            author_name: self.name.clone(),
            text,
            timestamp_ms: now_ms(),
        };
        if !valid_thread_reply(&reply) {
            return Err("Risposta non valida".into());
        }
        let event = ChatEvent::ThreadReply {
            root_id,
            reply: reply.clone(),
        };
        let persisted = self.persist_chat_event(&event).await?.is_some();
        if !persisted {
            publish_chat(&self.room, &self.identity, &self.name, event.clone(), None).await?;
        }
        let mut guard = self.state.lock().await;
        if apply_chat_event(&mut guard.messages, &event) {
            bump(&mut guard);
        }
        drop(guard);
        if persisted {
            self.publish_chat_event(event, true).await?;
        }
        Ok(())
    }

    /// Invia l'indicatore di scrittura, limitando la frequenza dei pacchetti.
    ///
    /// # Errors
    /// Ritorna un errore se la pubblicazione LiveKit fallisce.
    pub async fn set_typing(&self, active: bool) -> Result<(), String> {
        let now = now_ms();
        {
            let mut guard = self.state.lock().await;
            if guard.typing_sent_active == active
                && now.saturating_sub(guard.typing_sent_ms) < TYPING_THROTTLE_MS
            {
                return Ok(());
            }
            guard.typing_sent_active = active;
            guard.typing_sent_ms = now;
        }
        publish_chat(
            &self.room,
            &self.identity,
            &self.name,
            ChatEvent::Typing { active },
            None,
        )
        .await
    }

    /// Chiede agli altri partecipanti lo snapshot della cronologia.
    ///
    /// # Errors
    /// Ritorna un errore se la pubblicazione LiveKit fallisce.
    pub async fn request_sync(&self) -> Result<(), String> {
        if let Some(cloud) = self.cloud.as_ref() {
            let revision = self.state.lock().await.cloud_revision;
            match cloud.snapshot(&self.room_name, Some(revision)).await {
                Ok(Some(snapshot)) => {
                    let mut guard = self.state.lock().await;
                    apply_cloud_snapshot(&mut guard, snapshot);
                }
                Ok(None) => {
                    let mut guard = self.state.lock().await;
                    set_cloud_connection(&mut guard, true);
                }
                Err(error) => {
                    let mut guard = self.state.lock().await;
                    set_cloud_connection(&mut guard, false);
                    return Err(error);
                }
            }
        }
        publish_sync_requests(&self.room, &self.identity, &self.name).await
    }

    /// Restituisce la cronologia locale corrente.
    pub async fn history(&self) -> Vec<Message> {
        self.state.lock().await.messages.clone()
    }

    /// Restituisce l'identità LiveKit locale del canale.
    pub fn identity(&self) -> &str {
        &self.identity
    }

    /// Crea o aggiorna un server condiviso e lo pubblica sul canale.
    ///
    /// # Errors
    /// Ritorna un errore se i dati non sono validi o la pubblicazione fallisce.
    pub async fn upsert_server(&self, server: ServerInfo) -> Result<(), String> {
        if server.id.is_empty()
            || server.id.len() > 128
            || server.name.trim().is_empty()
            || server.name.chars().count() > 128
        {
            return Err("Server non valido".into());
        }
        let event = DirectoryEvent::UpsertServer {
            server: server.clone(),
        };
        let persisted = self.persist_directory_event(&event).await?.is_some();
        if !persisted {
            publish_directory(&self.room, &self.identity, &self.name, event.clone(), None).await?;
        }
        let mut guard = self.state.lock().await;
        let before = guard.directory.clone();
        guard.directory.apply(&self.identity, &self.identity, &event);
        if guard.directory != before {
            bump(&mut guard);
        }
        drop(guard);
        if persisted {
            self.publish_directory_event(event, true).await?;
        }
        Ok(())
    }

    /// Crea o aggiorna un canale condiviso e lo pubblica sul canale.
    ///
    /// # Errors
    /// Ritorna un errore se i dati non sono validi o la pubblicazione fallisce.
    pub async fn upsert_channel(&self, channel: crate::protocol::ChannelInfo) -> Result<(), String> {
        if channel.id.is_empty()
            || channel.id.len() > 128
            || channel.server_id.is_empty()
            || channel.name.trim().is_empty()
            || channel.name.chars().count() > 128
        {
            return Err("Canale non valido".into());
        }
        let event = DirectoryEvent::UpsertChannel {
            channel: channel.clone(),
        };
        let persisted = self.persist_directory_event(&event).await?.is_some();
        if !persisted {
            publish_directory(&self.room, &self.identity, &self.name, event.clone(), None).await?;
        }
        let mut guard = self.state.lock().await;
        let before = guard.directory.clone();
        guard.directory.apply(&self.identity, &self.identity, &event);
        if guard.directory != before {
            bump(&mut guard);
        }
        drop(guard);
        if persisted {
            self.publish_directory_event(event, true).await?;
        }
        Ok(())
    }

    /// Condivide un codice invito con gli altri partecipanti del canale.
    ///
    /// # Errors
    /// Ritorna un errore se l'invito non è valido o la pubblicazione fallisce.
    pub async fn send_invite(&self, invite: InviteCode) -> Result<(), String> {
        if invite.server_id.is_empty()
            || invite.channel_id.is_empty()
            || invite.room.is_empty()
            || invite.room.len() > 128
        {
            return Err("Invito non valido".into());
        }
        let event = DirectoryEvent::Invite {
            invite: invite.clone(),
        };
        let persisted = self.persist_directory_event(&event).await?.is_some();
        if !persisted {
            publish_directory(&self.room, &self.identity, &self.name, event.clone(), None).await?;
        }
        let mut guard = self.state.lock().await;
        if guard.directory.add_invite(invite) {
            bump(&mut guard);
        }
        drop(guard);
        if persisted {
            self.publish_directory_event(event, true).await?;
        }
        Ok(())
    }

    /// Restituisce la directory condivisa corrente.
    pub async fn directory(&self) -> DirectoryState {
        self.state.lock().await.directory.clone()
    }

    /// Legge gli aggiornamenti pendenti per l'interfaccia.
    ///
    /// # Errors
    /// Ritorna un errore se lo stato interno non è accessibile.
    pub async fn poll(&self) -> Result<ChatUpdate, String> {
        let mut guard = self.state.lock().await;
        let now = now_ms();
        if prune_typing(&mut guard, now) {
            bump(&mut guard);
        }
        let changed = guard.revision != guard.sent_revision;
        let update = ChatUpdate {
            messages: if changed {
                guard.messages.clone()
            } else {
                Vec::new()
            },
            typing: if changed {
                let mut names: Vec<String> = guard.typing.keys().cloned().collect();
                names.sort();
                names
            } else {
                Vec::new()
            },
            servers: if changed {
                guard.directory.servers.clone()
            } else {
                Vec::new()
            },
            invites: if changed {
                guard.directory.invites.clone()
            } else {
                Vec::new()
            },
            connected: guard.connected,
            revision: guard.revision,
            cloud_enabled: guard.cloud_enabled,
            cloud_connected: guard.cloud_connected,
        };
        if changed {
            guard.sent_revision = guard.revision;
        }
        Ok(update)
    }

    /// Termina il loop eventi e chiude il room LiveKit.
    pub async fn close(self) {
        self.events.abort();
        if let Some(events) = self.cloud_events {
            events.abort();
        }
        if let Err(e) = self.room.close().await {
            log::warn!("Chiusura chat fallita: {e}");
        }
    }
}

/// Coda ausiliaria usata dai test per simulare pacchetti in arrivo.
#[cfg(test)]
fn sample_state() -> ChatState {
    ChatState::default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::MAX_MESSAGES;

    fn message(id: &str, ts: u64) -> Message {
        Message {
            id: id.into(),
            author_id: "alice".into(),
            author_name: "Alice".into(),
            text: "ciao".into(),
            timestamp_ms: ts,
            reply_to: None,
            reply_preview: None,
            reactions: Vec::new(),
            thread: Vec::new(),
        }
    }

    #[test]
    fn incoming_message_bumps_revision_once() {
        let mut state = sample_state();
        let event = ChatEvent::Message {
            message: message("m1", 10),
        };
        assert!(apply_incoming(&mut state, "alice", "me", event.clone()).is_none());
        assert_eq!(state.revision, 1);
        assert_eq!(state.messages.len(), 1);
        apply_incoming(&mut state, "alice", "me", event);
        assert_eq!(state.revision, 1);
    }

    #[test]
    fn cloud_mode_still_accepts_typing_over_livekit() {
        let typing = ChatEvent::Typing { active: true };
        let message = ChatEvent::Message {
            message: message("m1", 1),
        };
        assert!(accept_livekit_chat_event(true, &typing));
        assert!(!accept_livekit_chat_event(true, &message));
        assert!(accept_livekit_chat_event(false, &message));

        let mut state = sample_state();
        state.cloud_enabled = true;
        apply_incoming(&mut state, "bob", "me", typing);
        assert!(state.typing.contains_key("bob"));
    }

    #[test]
    fn typing_expires_after_ttl() {
        let mut state = sample_state();
        state.typing.insert("bob".into(), 1_000);
        assert!(!prune_typing(&mut state, 1_000 + TYPING_TTL_MS));
        assert!(prune_typing(&mut state, 1_000 + TYPING_TTL_MS + 1));
        assert!(state.typing.is_empty());
    }

    #[test]
    fn sync_request_replies_only_to_others_with_history() {
        let mut state = sample_state();
        state.messages.push(message("a", 1));
        let own = apply_incoming(
            &mut state,
            "me",
            "me",
            ChatEvent::SyncRequest {
                requester: "me".into(),
            },
        );
        assert!(own.is_none());
        let other = apply_incoming(
            &mut state,
            "bob",
            "me",
            ChatEvent::SyncRequest {
                requester: "bob".into(),
            },
        );
        assert!(matches!(
            other,
            Some(ChatEvent::SyncSnapshot { requester, messages }) if requester == "bob" && messages.len() == 1
        ));
    }

    #[test]
    fn sync_snapshot_applies_only_to_requester() {
        let mut state = sample_state();
        let event = ChatEvent::SyncSnapshot {
            requester: "me".into(),
            messages: vec![message("a", 1), message("b", 2)],
        };
        apply_incoming(&mut state, "bob", "me", event.clone());
        assert_eq!(state.messages.len(), 2);
        assert_eq!(state.revision, 1);
        // Un altro client (identità "alice") non è il destinatario dello snapshot.
        let mut other = sample_state();
        apply_incoming(&mut other, "bob", "alice", event);
        assert!(other.messages.is_empty());
    }

    #[test]
    fn snapshot_respects_size_limit() {
        let many: Vec<Message> = (0..MAX_MESSAGES)
            .map(|i| message(&format!("m{i}"), i as u64))
            .collect();
        let snapshot = snapshot_messages(&many);
        assert!(!snapshot.is_empty());
        assert!(snapshot.len() <= MAX_SNAPSHOT_MESSAGES);
        assert!(serde_json::to_vec(&snapshot)
            .map_or(false, |bytes| bytes.len() <= MAX_PACKET_BYTES));
    }

    #[test]
    fn cloud_snapshot_replaces_stale_cached_messages_and_directory() {
        let mut state = sample_state();
        state.messages.push(message("stale", 1));
        state.directory.servers.push(ServerInfo {
            id: "stale-server".into(),
            name: "Nome vecchio".into(),
            color: "#fff".into(),
            channels: Vec::new(),
        });
        state.cloud_enabled = true;
        state.cloud_connected = true;

        apply_cloud_snapshot(
            &mut state,
            CloudSnapshot {
                revision: 7,
                servers: vec![ServerInfo {
                    id: "current-server".into(),
                    name: "Server aggiornato".into(),
                    color: "#000".into(),
                    channels: Vec::new(),
                }],
                messages: vec![message("current", 2)],
                invites: Vec::new(),
            },
        );

        assert_eq!(state.cloud_revision, 7);
        assert_eq!(state.messages.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["current"]);
        assert_eq!(state.directory.servers.len(), 1);
        assert_eq!(state.directory.servers[0].name, "Server aggiornato");
    }

    #[test]
    fn now_ms_is_nonzero() {
        assert!(now_ms() > 0);
    }

    #[tokio::test]
    async fn invalid_server_url_is_rejected_before_connecting() {
        let err = ChatConnection::connect_with_url(
            "chat-x".into(),
            "alice".into(),
            "Alice".into(),
            Some("http://localhost:7880"),
        )
        .await
        .err()
        .unwrap_or_default();
        assert!(err.contains("serverUrl"), "errore inatteso: {err}");
    }
}
