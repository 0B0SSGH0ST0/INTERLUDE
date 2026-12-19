use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::protocol::{
    apply_directory_event, toggle_reaction, valid_message, valid_thread_reply, ChatEvent,
    DirectoryEvent, InviteCode, Message, ServerInfo, ThreadReply,
};

const MAX_STORED_MESSAGES_PER_ROOM: usize = 100_000;

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct WorkspaceState {
    pub revision: u64,
    pub servers: Vec<ServerInfo>,
    pub messages: HashMap<String, Vec<Message>>,
    pub invites: Vec<InviteCode>,
}

#[derive(Clone, Debug)]
pub enum PersistMutation {
    Chat(ChatEvent),
    Directory(DirectoryEvent),
}

/// Applies a validated mutation in transaction order, advancing the revision only on change.
pub fn apply_mutation(
    state: &mut WorkspaceState,
    duplicate: bool,
    room: &str,
    mutation: &PersistMutation,
) -> Result<bool, String> {
    if duplicate {
        return Ok(false);
    }

    let changed = match mutation {
        PersistMutation::Chat(event) => apply_chat_mutation(state, room, event)?,
        PersistMutation::Directory(event) => apply_directory_mutation(state, event)?,
    };
    if changed {
        state.revision = state.revision.saturating_add(1);
    }
    Ok(changed)
}

fn apply_chat_mutation(
    state: &mut WorkspaceState,
    room: &str,
    event: &ChatEvent,
) -> Result<bool, String> {
    let messages = state.messages.entry(room.to_owned()).or_default();
    match event {
        ChatEvent::Message { message } => {
            if !valid_message(message) {
                return Err("Messaggio non valido".into());
            }
            if messages.iter().any(|existing| existing.id == message.id) {
                return Ok(false);
            }
            if messages.len() >= MAX_STORED_MESSAGES_PER_ROOM {
                return Err("Limite cronologia del canale raggiunto".into());
            }
            messages.push(message.clone());
            messages.sort_by_key(|item| item.timestamp_ms);
            Ok(true)
        }
        ChatEvent::Reaction {
            message_id,
            emoji,
            actor_id,
            remove,
        } => {
            if message_id.trim().is_empty()
                || message_id.len() > 128
                || emoji.trim().is_empty()
                || emoji.chars().count() > 8
                || actor_id.trim().is_empty()
                || actor_id.len() > 128
            {
                return Err("Reazione non valida".into());
            }
            let Some(message) = messages.iter_mut().find(|item| item.id == *message_id) else {
                return Ok(false);
            };
            let reactions = toggle_reaction(&message.reactions, emoji, actor_id, *remove);
            if reactions == message.reactions {
                return Ok(false);
            }
            message.reactions = reactions;
            Ok(true)
        }
        ChatEvent::ThreadReply { root_id, reply } => {
            if root_id.trim().is_empty() || root_id.len() > 128 || !valid_thread_reply(reply) {
                return Err("Risposta del thread non valida".into());
            }
            let Some(root) = messages.iter_mut().find(|item| item.id == *root_id) else {
                return Ok(false);
            };
            if root.thread.iter().any(|existing| existing.id == reply.id) {
                return Ok(false);
            }
            root.thread.push(reply.clone());
            root.thread.sort_by_key(|item| item.timestamp_ms);
            Ok(true)
        }
        ChatEvent::Typing { .. }
        | ChatEvent::SyncRequest { .. }
        | ChatEvent::SyncSnapshot { .. } => Err("Evento non persistibile".into()),
    }
}

fn apply_directory_mutation(
    state: &mut WorkspaceState,
    event: &DirectoryEvent,
) -> Result<bool, String> {
    match event {
        DirectoryEvent::UpsertServer { server } => {
            if server.id.trim().is_empty()
                || server.id.len() > 128
                || server.name.trim().is_empty()
                || server.name.chars().count() > 128
            {
                return Err("Server non valido".into());
            }
            let before = state.servers.clone();
            apply_directory_event(&mut state.servers, event);
            Ok(state.servers != before)
        }
        DirectoryEvent::UpsertChannel { channel } => {
            if channel.id.trim().is_empty()
                || channel.id.len() > 128
                || channel.server_id.trim().is_empty()
                || channel.name.trim().is_empty()
                || channel.name.chars().count() > 128
            {
                return Err("Canale non valido".into());
            }
            if !state.servers.iter().any(|server| server.id == channel.server_id) {
                return Err("Il server del canale non esiste".into());
            }
            let before = state.servers.clone();
            apply_directory_event(&mut state.servers, event);
            Ok(state.servers != before)
        }
        DirectoryEvent::Invite { invite } => add_invite(&mut state.invites, invite),
        DirectoryEvent::RequestSnapshot { .. } | DirectoryEvent::Snapshot { .. } => {
            Err("Evento directory non persistibile".into())
        }
    }
}

fn add_invite(invites: &mut Vec<InviteCode>, invite: &InviteCode) -> Result<bool, String> {
    if invite.server_id.trim().is_empty()
        || invite.channel_id.trim().is_empty()
        || invite.room.trim().is_empty()
        || invite.room.len() > 128
    {
        return Err("Invito non valido".into());
    }
    if invites.contains(invite) {
        return Ok(false);
    }
    invites.push(invite.clone());
    Ok(true)
}

/// Returns the latest 300 messages for the existing desktop UI contract.
pub fn visible_messages(state: &WorkspaceState, room: &str) -> Vec<Message> {
    let messages = state.messages.get(room).map(Vec::as_slice).unwrap_or_default();
    messages[messages.len().saturating_sub(300)..].to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::{ChannelInfo, ChannelKind, Reaction, ReplyPreview};

    fn message(id: &str) -> Message {
        Message {
            id: id.into(),
            author_id: "alice".into(),
            author_name: "Alice".into(),
            text: "ciao".into(),
            timestamp_ms: 1,
            reply_to: None,
            reply_preview: None::<ReplyPreview>,
            reactions: Vec::new(),
            thread: Vec::new(),
        }
    }

    fn server() -> ServerInfo {
        ServerInfo {
            id: "s1".into(),
            name: "Server".into(),
            color: "#4752c4".into(),
            channels: Vec::new(),
        }
    }

    fn channel(id: &str) -> ChannelInfo {
        ChannelInfo {
            id: id.into(),
            server_id: "s1".into(),
            name: id.into(),
            kind: ChannelKind::Text,
            room: format!("chat-{id}"),
            description: String::new(),
        }
    }

    #[test]
    fn duplicate_message_and_thread_ids_are_idempotent() {
        let mut state = WorkspaceState::default();
        let event = PersistMutation::Chat(ChatEvent::Message {
            message: message("m1"),
        });
        assert!(apply_mutation(&mut state, false, "chat-s1", &event).unwrap_or(false));
        assert!(!apply_mutation(&mut state, false, "chat-s1", &event).unwrap_or(true));

        let reply = ThreadReply {
            id: "r1".into(),
            author_id: "bob".into(),
            author_name: "Bob".into(),
            text: "risposta".into(),
            timestamp_ms: 2,
        };
        let event = PersistMutation::Chat(ChatEvent::ThreadReply {
            root_id: "m1".into(),
            reply,
        });
        assert!(apply_mutation(&mut state, false, "chat-s1", &event).unwrap_or(false));
        assert!(!apply_mutation(&mut state, false, "chat-s1", &event).unwrap_or(true));
        assert_eq!(state.messages["chat-s1"][0].thread.len(), 1);
    }

    #[test]
    fn reaction_removal_is_authoritative_in_later_snapshots() {
        let mut state = WorkspaceState::default();
        state.messages.insert("chat-s1".into(), vec![message("m1")]);
        let add = PersistMutation::Chat(ChatEvent::Reaction {
            message_id: "m1".into(),
            emoji: "👍".into(),
            actor_id: "alice".into(),
            remove: false,
        });
        let remove = PersistMutation::Chat(ChatEvent::Reaction {
            message_id: "m1".into(),
            emoji: "👍".into(),
            actor_id: "alice".into(),
            remove: true,
        });
        assert!(apply_mutation(&mut state, false, "chat-s1", &add).unwrap_or(false));
        assert!(apply_mutation(&mut state, false, "chat-s1", &remove).unwrap_or(false));
        assert!(state.messages["chat-s1"][0].reactions.is_empty());
        assert!(!apply_mutation(&mut state, true, "chat-s1", &add).unwrap_or(true));
        assert!(visible_messages(&state, "chat-s1")[0].reactions.is_empty());
    }

    #[tokio::test]
    async fn concurrent_channel_updates_preserve_all_channels() {
        let state = std::sync::Arc::new(tokio::sync::Mutex::new(WorkspaceState::default()));
        let left = {
            let state = std::sync::Arc::clone(&state);
            tokio::spawn(async move {
                let mut guard = state.lock().await;
                let server_event = PersistMutation::Directory(DirectoryEvent::UpsertServer {
                    server: server(),
                });
                apply_mutation(&mut guard, false, "", &server_event).unwrap_or(false);
                let channel_event =
                    PersistMutation::Directory(DirectoryEvent::UpsertChannel {
                        channel: channel("left"),
                    });
                apply_mutation(&mut guard, false, "", &channel_event).unwrap_or(false)
            })
        };
        let right = {
            let state = std::sync::Arc::clone(&state);
            tokio::spawn(async move {
                let mut guard = state.lock().await;
                apply_mutation(
                    &mut guard,
                    false,
                    "",
                    &PersistMutation::Directory(DirectoryEvent::UpsertChannel {
                        channel: channel("right"),
                    }),
                )
                .unwrap_or(false)
            })
        };
        assert!(left.await.unwrap_or(false));
        assert!(right.await.unwrap_or(false));
        let guard = state.lock().await;
        assert_eq!(guard.servers[0].channels.len(), 2);
    }

    #[test]
    fn stale_directory_snapshot_cannot_be_applied_as_a_mutation() {
        let mut state = WorkspaceState::default();
        state.servers.push(server());
        let rename = PersistMutation::Directory(DirectoryEvent::UpsertServer {
            server: ServerInfo {
                name: "Aggiornato".into(),
                ..server()
            },
        });
        assert!(apply_mutation(&mut state, false, "", &rename).unwrap_or(false));
        let stale_snapshot = PersistMutation::Directory(DirectoryEvent::Snapshot {
            requester: "me".into(),
            servers: vec![server()],
        });
        assert!(apply_mutation(&mut state, false, "", &stale_snapshot).is_err());
        assert_eq!(state.servers[0].name, "Aggiornato");
    }

    #[test]
    fn snapshot_keeps_removed_reactions_out_of_wire_state() {
        let mut msg = message("m2");
        msg.reactions = vec![Reaction {
            emoji: "👍".into(),
            user_ids: vec!["alice".into()],
        }];
        let mut state = WorkspaceState::default();
        state.messages.insert("room".into(), vec![msg]);
        let remove = PersistMutation::Chat(ChatEvent::Reaction {
            message_id: "m2".into(),
            emoji: "👍".into(),
            actor_id: "alice".into(),
            remove: true,
        });
        assert!(apply_mutation(&mut state, false, "room", &remove).unwrap_or(false));
        assert!(visible_messages(&state, "room")[0].reactions.is_empty());
    }

    #[test]
    fn serialized_workspace_restores_directory_threads_and_reactions() {
        let mut stored_message = message("m3");
        stored_message.reactions.push(crate::protocol::Reaction {
            emoji: "❤️".into(),
            user_ids: vec!["bob".into()],
        });
        stored_message.thread.push(ThreadReply {
            id: "r1".into(),
            author_id: "bob".into(),
            author_name: "Bob".into(),
            text: "ci sono".into(),
            timestamp_ms: 2,
        });
        let mut state = WorkspaceState::default();
        state.revision = 42;
        state.servers.push(server());
        state.messages.insert("chat-s1".into(), vec![stored_message]);
        state.invites.push(InviteCode {
            server_id: "s1".into(),
            channel_id: "s1-general".into(),
            room: "chat-s1-general".into(),
            server_name: "Server".into(),
            channel_name: "general".into(),
        });

        let encoded = serde_json::to_vec(&state).expect("workspace serializes");
        let restored: WorkspaceState = serde_json::from_slice(&encoded).expect("workspace restores");

        assert_eq!(restored, state);
        assert_eq!(restored.messages["chat-s1"][0].reactions.len(), 1);
        assert_eq!(restored.messages["chat-s1"][0].thread.len(), 1);
    }
}
