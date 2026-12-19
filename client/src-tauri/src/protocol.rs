//! Tipi di protocollo condivisi tra chat, directory e interfaccia.
//!
//! Il trasporto resta LiveKit: tutti gli eventi viaggiano come data packet su
//! topic dedicati. I tipi qui definiti sono `serde`-serializzabili con lo
//! schema camelCase atteso dal frontend e vengono esposti a Tauri. Le funzioni
//! pure di merge sono testate unitariamente per evitare duplicati durante
//! riconnessioni e sincronizzazioni.

use serde::{Deserialize, Serialize};

/// Topic LiveKit dei messaggi e degli eventi di chat.
pub const CHAT_TOPIC: &str = "lightchat.text.v2";
/// Topic LiveKit della directory condivisa di server e canali.
pub const DIRECTORY_TOPIC: &str = "lightchat.directory.v1";
/// Versione corrente del protocollo chat.
pub const CHAT_VERSION: u8 = 2;
/// Versione corrente del protocollo directory.
pub const DIRECTORY_VERSION: u8 = 1;
/// Numero massimo di messaggi conservati per canale.
pub const MAX_MESSAGES: usize = 300;
/// Lunghezza massima del testo di un messaggio, in caratteri.
pub const MAX_TEXT_CHARS: usize = 4000;
/// Dimensione massima di un payload, in byte.
pub const MAX_PACKET_BYTES: usize = 16384;

/// Anteprima del messaggio a cui si risponde.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplyPreview {
    /// Nome visualizzato dell'autore del messaggio originale.
    pub author_name: String,
    /// Testo troncato del messaggio originale.
    pub text: String,
}

/// Reazione aggregata a un messaggio.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Reaction {
    /// Emoji della reazione.
    pub emoji: String,
    /// Identità LiveKit degli utenti che hanno reagito.
    #[serde(rename = "userIds")]
    pub user_ids: Vec<String>,
}

/// Risposta in un thread condiviso.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ThreadReply {
    /// Identificativo univoco della risposta.
    pub id: String,
    /// Identità LiveKit dell'autore.
    #[serde(rename = "authorId")]
    pub author_id: String,
    /// Nome visualizzato dell'autore.
    #[serde(rename = "authorName")]
    pub author_name: String,
    /// Testo della risposta.
    pub text: String,
    /// Timestamp UNIX in millisecondi.
    #[serde(rename = "timestampMs")]
    pub timestamp_ms: u64,
}

/// Messaggio di chat con reazioni e thread già risolti.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Message {
    /// Identificativo univoco del messaggio.
    pub id: String,
    /// Identità LiveKit dell'autore.
    #[serde(rename = "authorId")]
    pub author_id: String,
    /// Nome visualizzato dell'autore.
    #[serde(rename = "authorName")]
    pub author_name: String,
    /// Testo del messaggio.
    pub text: String,
    /// Timestamp UNIX in millisecondi.
    #[serde(rename = "timestampMs")]
    pub timestamp_ms: u64,
    /// Messaggio a cui questo risponde, se presente.
    #[serde(default, rename = "replyTo")]
    pub reply_to: Option<String>,
    /// Anteprima del messaggio a cui si risponde.
    #[serde(default, rename = "replyPreview")]
    pub reply_preview: Option<ReplyPreview>,
    /// Reazioni correnti.
    #[serde(default)]
    pub reactions: Vec<Reaction>,
    /// Risposte nel thread.
    #[serde(default)]
    pub thread: Vec<ThreadReply>,
}

/// Inviluppo comune a tutti i data packet di LightChat.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Envelope<T> {
    /// Versione del protocollo.
    pub v: u8,
    /// Identità LiveKit del mittente.
    pub from: String,
    /// Nome visualizzato del mittente.
    pub name: String,
    /// Evento trasportato.
    pub event: T,
}

/// Evento scambiato nei canali testuali.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ChatEvent {
    /// Nuovo messaggio, con eventuale risposta e anteprima.
    Message { message: Message },
    /// Aggiunta o rimozione di una reazione.
    Reaction {
        message_id: String,
        emoji: String,
        actor_id: String,
        remove: bool,
    },
    /// Risposta condivisa in un thread.
    ThreadReply { root_id: String, reply: ThreadReply },
    /// Indicatore di scrittura, con scadenza gestita dal client.
    Typing { active: bool },
    /// Richiesta di cronologia a un altro partecipante.
    SyncRequest { requester: String },
    /// Cronologia inviata al solo richiedente.
    SyncSnapshot {
        requester: String,
        messages: Vec<Message>,
    },
}

/// Tipo di canale della directory condivisa.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChannelKind {
    /// Canale testuale.
    Text,
    /// Canale vocale.
    Voice,
}

/// Canale condiviso tra i client.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelInfo {
    /// Identificativo stabile del canale.
    pub id: String,
    /// Server di appartenenza.
    pub server_id: String,
    /// Nome visualizzato.
    pub name: String,
    /// Tipo di canale.
    pub kind: ChannelKind,
    /// Nome del canale LiveKit (solo per i canali vocali).
    #[serde(default)]
    pub room: String,
    /// Descrizione del canale.
    #[serde(default)]
    pub description: String,
}

/// Server condiviso tra i client.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServerInfo {
    /// Identificativo stabile del server.
    pub id: String,
    /// Nome visualizzato.
    pub name: String,
    /// Colore dell'icona.
    pub color: String,
    /// Canali del server.
    pub channels: Vec<ChannelInfo>,
}

/// Codice di invito: tutto ciò che serve per entrare nello spazio condiviso.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InviteCode {
    /// Identificativo del server.
    pub server_id: String,
    /// Identificativo del canale.
    pub channel_id: String,
    /// Nome del canale LiveKit da aprire.
    pub room: String,
    /// Nome del server, per la creazione locale.
    pub server_name: String,
    /// Nome del canale, per la creazione locale.
    pub channel_name: String,
}

/// Evento scambiato nella directory condivisa.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum DirectoryEvent {
    /// Creazione o aggiornamento di un server.
    UpsertServer { server: ServerInfo },
    /// Creazione o aggiornamento di un canale.
    UpsertChannel { channel: ChannelInfo },
    /// Richiesta di uno snapshot completo della directory.
    RequestSnapshot { requester: String },
    /// Snapshot inviato al solo richiedente.
    Snapshot {
        requester: String,
        servers: Vec<ServerInfo>,
    },
    /// Invito a un canale.
    Invite { invite: InviteCode },
}

/// Verifica i limiti di lunghezza di un testo e di un identificativo.
pub fn validate_text(text: &str, id: &str) -> bool {
    let chars = text.trim().chars().count();
    chars > 0 && chars <= MAX_TEXT_CHARS && !id.trim().is_empty() && id.len() <= 128
}

/// Verifica i limiti di un'identità LiveKit e di un nome visualizzato.
pub fn validate_identity(identity: &str, name: &str) -> bool {
    !identity.trim().is_empty()
        && identity.len() <= 128
        && !name.trim().is_empty()
        && name.chars().count() <= 128
}

/// Aggiunge o rimuove una reazione, restituendo il nuovo stato.
pub fn toggle_reaction(
    reactions: &[Reaction],
    emoji: &str,
    user_id: &str,
    remove: bool,
) -> Vec<Reaction> {
    let mut users: Vec<String> = reactions
        .iter()
        .find(|r| r.emoji == emoji)
        .map(|r| r.user_ids.clone())
        .unwrap_or_default();
    if remove {
        users.retain(|u| u != user_id);
    } else if !users.iter().any(|u| u == user_id) {
        users.push(user_id.to_owned());
    }
    let mut out: Vec<Reaction> = reactions
        .iter()
        .filter(|r| r.emoji != emoji)
        .cloned()
        .collect();
    if !users.is_empty() {
        out.push(Reaction {
            emoji: emoji.to_owned(),
            user_ids: users,
        });
    }
    out
}

/// Unisce due copie dello stesso messaggio unendo reazioni e risposte nel thread.
///
/// Lo snapshot ricevuto da un altro client può contenere reazioni/thread che
/// il client locale non ha ancora: non vanno scartati solo perché l'id esiste già.
fn merge_message_copies(base: &Message, incoming: &Message) -> Message {
    let mut merged = incoming.clone();
    for reaction in &base.reactions {
        match merged.reactions.iter_mut().find(|r| r.emoji == reaction.emoji) {
            Some(current) => {
                // Utenti già noti restano per primi, poi gli eventuali nuovi.
                let mut users = reaction.user_ids.clone();
                for user in &current.user_ids {
                    if !users.contains(user) {
                        users.push(user.clone());
                    }
                }
                current.user_ids = users;
            }
            None => merged.reactions.push(reaction.clone()),
        }
    }
    let mut threads: Vec<ThreadReply> = Vec::with_capacity(base.thread.len() + incoming.thread.len());
    for reply in base.thread.iter().chain(incoming.thread.iter()) {
        if !threads.iter().any(|t| t.id == reply.id) {
            threads.push(reply.clone());
        }
    }
    threads.sort_by_key(|t| t.timestamp_ms);
    merged.thread = threads;
    merged
}

/// Unisce due cronologie senza duplicati, mantenendo i messaggi più recenti.
pub fn merge_messages(existing: &[Message], incoming: &[Message]) -> Vec<Message> {
    let mut out: Vec<Message> = Vec::with_capacity(existing.len() + incoming.len());
    for message in existing.iter().chain(incoming.iter()) {
        if !valid_message(message) {
            continue;
        }
        match out.iter_mut().find(|m| m.id == message.id) {
            Some(current) => {
                let merged = merge_message_copies(current, message);
                *current = merged;
            }
            None => out.push(message.clone()),
        }
    }
    out.sort_by_key(|m| m.timestamp_ms);
    if out.len() > MAX_MESSAGES {
        let excess = out.len() - MAX_MESSAGES;
        out.drain(..excess);
    }
    out
}

/// Verifica che un messaggio rispetti i limiti di protocollo.
pub fn valid_message(message: &Message) -> bool {
    !message.id.trim().is_empty()
        && message.id.len() <= 128
        && !message.author_id.trim().is_empty()
        && message.author_id.len() <= 128
        && !message.author_name.trim().is_empty()
        && message.author_name.chars().count() <= 128
        && validate_text(&message.text, &message.id)
        && message
            .reply_to
            .as_ref()
            .map_or(true, |id| !id.trim().is_empty() && id.len() <= 128)
        && message.reactions.iter().all(|reaction| {
            !reaction.emoji.is_empty()
                && reaction.emoji.chars().count() <= 8
                && reaction
                    .user_ids
                    .iter()
                    .all(|id| !id.trim().is_empty() && id.len() <= 128)
        })
        && message.thread.iter().all(valid_thread_reply)
}

/// Applica un evento chat a una cronologia, scartando duplicati.
///
/// Ritorna `true` se la cronologia è cambiata.
pub fn apply_chat_event(messages: &mut Vec<Message>, event: &ChatEvent) -> bool {
    let before = messages.clone();
    match event {
        ChatEvent::Message { message } => {
            if valid_message(message) && !messages.iter().any(|m| m.id == message.id) {
                messages.push(message.clone());
                messages.sort_by_key(|m| m.timestamp_ms);
                if messages.len() > MAX_MESSAGES {
                    let excess = messages.len() - MAX_MESSAGES;
                    messages.drain(..excess);
                }
            }
        }
        ChatEvent::Reaction {
            message_id,
            emoji,
            actor_id,
            remove,
        } => {
            if emoji.trim().is_empty()
                || emoji.chars().count() > 8
                || actor_id.trim().is_empty()
                || actor_id.len() > 128
            {
                return false;
            }
            if let Some(message) = messages.iter_mut().find(|m| &m.id == message_id) {
                message.reactions = toggle_reaction(&message.reactions, emoji, actor_id, *remove);
            }
        }
        ChatEvent::ThreadReply { root_id, reply } => {
            if !valid_thread_reply(reply) {
                return false;
            }
            if let Some(message) = messages.iter_mut().find(|m| &m.id == root_id) {
                if !message.thread.iter().any(|t| t.id == reply.id) {
                    message.thread.push(reply.clone());
                    message.thread.sort_by_key(|t| t.timestamp_ms);
                    if message.thread.len() > MAX_MESSAGES {
                        let excess = message.thread.len() - MAX_MESSAGES;
                        message.thread.drain(..excess);
                    }
                }
            }
        }
        ChatEvent::SyncSnapshot {
            messages: incoming, ..
        } => {
            *messages = merge_messages(messages, incoming);
        }
        ChatEvent::Typing { .. } | ChatEvent::SyncRequest { .. } => {}
    }
    before != *messages
}

/// Verifica che una risposta di thread rispetti i limiti di protocollo.
pub fn valid_thread_reply(reply: &ThreadReply) -> bool {
    !reply.id.trim().is_empty()
        && reply.id.len() <= 128
        && !reply.author_id.trim().is_empty()
        && reply.author_id.len() <= 128
        && !reply.author_name.trim().is_empty()
        && reply.author_name.chars().count() <= 128
        && validate_text(&reply.text, &reply.id)
}

/// Unisce un canale in arrivo con la copia già nota.
///
/// Un rename può arrivare senza `room`/`description` (campi vuoti): in quel
/// caso si conserva il valore già noto invece di azzerare la stanza del canale
/// (che per gli inviti può essere diversa da quella derivata dall'id).
fn merge_channel(existing: &ChannelInfo, incoming: &ChannelInfo) -> ChannelInfo {
    let mut out = incoming.clone();
    if out.room.trim().is_empty() {
        out.room = existing.room.clone();
    }
    if out.description.is_empty() {
        out.description = existing.description.clone();
    }
    out
}

/// Unisce uno snapshot della directory con lo stato locale.
pub fn merge_servers(existing: &[ServerInfo], incoming: &[ServerInfo]) -> Vec<ServerInfo> {
    let mut out: Vec<ServerInfo> = existing.to_vec();
    for server in incoming {
        if server.id.is_empty() || server.id.len() > 128 {
            continue;
        }
        match out.iter_mut().find(|s| s.id == server.id) {
            Some(current) => {
                if !server.name.is_empty() {
                    current.name = server.name.clone();
                }
                if !server.color.is_empty() {
                    current.color = server.color.clone();
                }
                for channel in &server.channels {
                    if channel.id.is_empty() || channel.id.len() > 128 {
                        continue;
                    }
                    match current.channels.iter_mut().find(|c| c.id == channel.id) {
                        Some(existing_channel) => {
                            *existing_channel = merge_channel(existing_channel, channel)
                        }
                        None => current.channels.push(channel.clone()),
                    }
                }
            }
            None => out.push(server.clone()),
        }
    }
    out
}

/// Applica un evento directory a uno stato locale.
pub fn apply_directory_event(servers: &mut Vec<ServerInfo>, event: &DirectoryEvent) -> bool {
    match event {
        DirectoryEvent::UpsertServer { server } => {
            let before = servers.clone();
            *servers = merge_servers(servers, std::slice::from_ref(server));
            before != *servers
        }
        DirectoryEvent::UpsertChannel { channel } => {
            if let Some(server) = servers.iter_mut().find(|s| s.id == channel.server_id) {
                match server.channels.iter_mut().find(|c| c.id == channel.id) {
                    Some(existing_channel) => {
                        let merged = merge_channel(existing_channel, channel);
                        if merged == *existing_channel {
                            return false;
                        }
                        *existing_channel = merged;
                        true
                    }
                    None => {
                        server.channels.push(channel.clone());
                        true
                    }
                }
            } else {
                false
            }
        }
        DirectoryEvent::Snapshot {
            servers: incoming, ..
        } => {
            let merged = merge_servers(servers, incoming);
            let changed = merged != *servers;
            *servers = merged;
            changed
        }
        DirectoryEvent::Invite { .. } | DirectoryEvent::RequestSnapshot { .. } => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_message(id: &str, ts: u64) -> Message {
        Message {
            id: id.to_owned(),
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
    fn validates_text_and_identity() {
        assert!(validate_text("ciao", "id"));
        assert!(!validate_text("  ", "id"));
        assert!(!validate_text(&"x".repeat(MAX_TEXT_CHARS + 1), "id"));
        assert!(!validate_text("ciao", &"x".repeat(129)));
        assert!(validate_identity("id", "Nome"));
        assert!(!validate_identity(" ", "Nome"));
        assert!(!validate_identity("id", " "));

        assert!(!valid_message(&sample_message("", 0)));
        let mut invalid_message = sample_message("id", 1);
        invalid_message.author_id = " ".into();
        assert!(!valid_message(&invalid_message));
        let mut reply = ThreadReply {
            id: " ".into(),
            author_id: "bob".into(),
            author_name: "Bob".into(),
            text: "reply".into(),
            timestamp_ms: 1,
        };
        assert!(!valid_thread_reply(&reply));
        reply.id = "reply".into();
        assert!(valid_thread_reply(&reply));
    }

    #[test]
    fn reaction_toggle_adds_removes_and_deduplicates() {
        let empty = Vec::new();
        let one = toggle_reaction(&empty, "👍", "alice", false);
        assert_eq!(one[0].user_ids, vec!["alice"]);
        let same = toggle_reaction(&one, "👍", "alice", false);
        assert_eq!(same[0].user_ids, vec!["alice"]);
        let two = toggle_reaction(&same, "👍", "bob", false);
        assert_eq!(two[0].user_ids, vec!["alice", "bob"]);
        let removed = toggle_reaction(&two, "👍", "alice", true);
        assert_eq!(removed[0].user_ids, vec!["bob"]);
        assert!(toggle_reaction(&one, "👍", "alice", true).is_empty());
    }

    #[test]
    fn chat_events_apply_and_deduplicate() {
        let mut messages = Vec::new();
        let first = sample_message("m1", 10);
        let event = ChatEvent::Message {
            message: first.clone(),
        };
        assert!(apply_chat_event(&mut messages, &event));
        assert!(!apply_chat_event(&mut messages, &event));
        assert_eq!(messages.len(), 1);

        let reaction = ChatEvent::Reaction {
            message_id: "m1".into(),
            emoji: "🔥".into(),
            actor_id: "bob".into(),
            remove: false,
        };
        assert!(apply_chat_event(&mut messages, &reaction));
        assert!(!apply_chat_event(&mut messages, &reaction));
        assert_eq!(messages[0].reactions[0].user_ids, vec!["bob"]);

        let reply = ThreadReply {
            id: "t1".into(),
            author_id: "bob".into(),
            author_name: "Bob".into(),
            text: "risposta".into(),
            timestamp_ms: 11,
        };
        let thread = ChatEvent::ThreadReply {
            root_id: "m1".into(),
            reply: reply.clone(),
        };
        assert!(apply_chat_event(&mut messages, &thread));
        assert!(!apply_chat_event(&mut messages, &thread));
        assert_eq!(messages[0].thread, vec![reply]);
    }

    #[test]
    fn sync_snapshot_merges_without_duplicates() {
        let mut messages = vec![sample_message("a", 10)];
        let incoming = vec![sample_message("a", 10), sample_message("b", 20)];
        let event = ChatEvent::SyncSnapshot {
            requester: "me".into(),
            messages: incoming,
        };
        assert!(apply_chat_event(&mut messages, &event));
        assert_eq!(messages.len(), 2);
        assert!(!apply_chat_event(&mut messages, &event));
    }

    #[test]
    fn sync_snapshot_merges_reactions_and_thread_for_existing_message() {
        let mut existing_msg = sample_message("a", 10);
        existing_msg.reactions = vec![Reaction { emoji: "👍".into(), user_ids: vec!["alice".into()] }];
        let mut incoming_msg = sample_message("a", 10);
        incoming_msg.reactions = vec![Reaction { emoji: "👍".into(), user_ids: vec!["bob".into()] }];
        incoming_msg.thread = vec![ThreadReply {
            id: "t1".into(),
            author_id: "bob".into(),
            author_name: "Bob".into(),
            text: "risposta".into(),
            timestamp_ms: 11,
        }];
        let merged = merge_messages(&[existing_msg], &[incoming_msg]);
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0].reactions.len(), 1);
        assert_eq!(merged[0].reactions[0].user_ids, vec!["alice", "bob"]);
        assert_eq!(merged[0].thread.len(), 1);
        assert_eq!(merged[0].thread[0].id, "t1");
    }

    #[test]
    fn merge_messages_sorts_and_caps() {
        let existing = vec![sample_message("b", 20), sample_message("a", 10)];
        let incoming = vec![sample_message("a", 10), sample_message("c", 30)];
        let merged = merge_messages(&existing, &incoming);
        assert_eq!(
            merged.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            vec!["a", "b", "c"]
        );

        let many: Vec<Message> = (0..MAX_MESSAGES + 20)
            .map(|i| sample_message(&format!("m{i}"), i as u64))
            .collect();
        assert_eq!(merge_messages(&many, &[]).len(), MAX_MESSAGES);
    }

    #[test]
    fn directory_merge_and_events() {
        let server = ServerInfo {
            id: "s".into(),
            name: "Server".into(),
            color: "#fff".into(),
            channels: Vec::new(),
        };
        let mut servers = Vec::new();
        assert!(apply_directory_event(
            &mut servers,
            &DirectoryEvent::UpsertServer {
                server: server.clone()
            }
        ));
        assert!(!apply_directory_event(
            &mut servers,
            &DirectoryEvent::UpsertServer { server }
        ));

        let channel = ChannelInfo {
            id: "s-general".into(),
            server_id: "s".into(),
            name: "general".into(),
            kind: ChannelKind::Text,
            room: String::new(),
            description: "Generale".into(),
        };
        assert!(apply_directory_event(
            &mut servers,
            &DirectoryEvent::UpsertChannel {
                channel: channel.clone()
            }
        ));
        assert!(!apply_directory_event(
            &mut servers,
            &DirectoryEvent::UpsertChannel { channel }
        ));
        assert_eq!(servers[0].channels.len(), 1);
    }

    #[test]
    fn channel_rename_preserves_custom_room() {
        let mut servers = vec![ServerInfo {
            id: "s".into(),
            name: "Server".into(),
            color: "#fff".into(),
            channels: vec![ChannelInfo {
                id: "s-general".into(),
                server_id: "s".into(),
                name: "general".into(),
                kind: ChannelKind::Text,
                room: "chat-custom-room".into(),
                description: "Descrizione".into(),
            }],
        }];
        // Rename in arrivo senza room/descrizione: non deve azzerarli.
        let rename = ChannelInfo {
            id: "s-general".into(),
            server_id: "s".into(),
            name: "chiacchiere".into(),
            kind: ChannelKind::Text,
            room: String::new(),
            description: String::new(),
        };
        assert!(apply_directory_event(
            &mut servers,
            &DirectoryEvent::UpsertChannel { channel: rename }
        ));
        assert_eq!(servers[0].channels[0].name, "chiacchiere");
        assert_eq!(servers[0].channels[0].room, "chat-custom-room");
        assert_eq!(servers[0].channels[0].description, "Descrizione");
    }

    #[test]
    fn envelope_roundtrip() -> Result<(), serde_json::Error> {
        let event = ChatEvent::Typing { active: true };
        let envelope = Envelope {
            v: CHAT_VERSION,
            from: "id".into(),
            name: "Nome".into(),
            event,
        };
        let json = serde_json::to_string(&envelope)?;
        let decoded: Envelope<ChatEvent> = serde_json::from_str(&json)?;
        assert_eq!(decoded.v, CHAT_VERSION);
        assert!(matches!(decoded.event, ChatEvent::Typing { active: true }));
        assert!(json.contains("\"v\":2"));
        Ok(())
    }

    #[test]
    fn wire_message_uses_camel_case() -> Result<(), serde_json::Error> {
        let message = sample_message("m", 1);
        let json = serde_json::to_string(&message)?;
        assert!(json.contains("\"authorId\":\"alice\""));
        assert!(json.contains("\"timestampMs\":1"));
        Ok(())
    }
}
