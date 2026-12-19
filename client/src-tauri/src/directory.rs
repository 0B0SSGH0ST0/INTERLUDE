//! Stato della directory condivisa (server, canali, inviti) e relative regole di merge.
//!
//! In modalità locale la directory viaggia sul room LiveKit. In modalità
//! online l'API persistente è autorevole e sostituisce la cache locale.

use crate::protocol::{
    apply_directory_event, merge_servers, ChannelInfo, DirectoryEvent, InviteCode, ServerInfo,
};

/// Stato locale della directory condivisa.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct DirectoryState {
    /// Server e canali noti al client.
    pub servers: Vec<ServerInfo>,
    /// Inviti ricevuti, senza duplicati.
    pub invites: Vec<InviteCode>,
    /// Canali arrivati prima del loro server: applicati appena il server è noto.
    pending_channels: Vec<ChannelInfo>,
}

impl DirectoryState {
    /// Crea uno stato vuoto.
    pub fn new() -> Self {
        Self::default()
    }

    /// Replaces the local view with the authoritative persistent API snapshot.
    pub fn replace_snapshot(&mut self, servers: Vec<ServerInfo>, invites: Vec<InviteCode>) {
        self.servers = servers;
        self.invites = invites;
        self.pending_channels.clear();
    }

    /// Applica un evento ricevuto, rispettando i destinatari degli snapshot.
    ///
    /// Ritorna un evento da pubblicare in risposta a `RequestSnapshot`.
    pub fn apply(&mut self, _from: &str, self_identity: &str, event: &DirectoryEvent) -> Option<DirectoryEvent> {
        match event {
            DirectoryEvent::RequestSnapshot { requester } => {
                if requester == self_identity || self.servers.is_empty() {
                    return None;
                }
                Some(DirectoryEvent::Snapshot {
                    requester: requester.clone(),
                    servers: self.servers.clone(),
                })
            }
            DirectoryEvent::Snapshot { requester, servers } => {
                if requester == self_identity {
                    let merged = merge_servers(&self.servers, servers);
                    if merged != self.servers {
                        self.servers = merged;
                    }
                    self.flush_pending_channels();
                }
                None
            }
            DirectoryEvent::Invite { invite } => {
                if !self.invites.contains(invite)
                    && !invite.server_id.is_empty()
                    && !invite.room.is_empty()
                {
                    self.invites.push(invite.clone());
                }
                None
            }
            DirectoryEvent::UpsertServer { .. } => {
                apply_directory_event(&mut self.servers, event);
                self.flush_pending_channels();
                None
            }
            DirectoryEvent::UpsertChannel { channel } => {
                if self.servers.iter().any(|s| s.id == channel.server_id) {
                    apply_directory_event(&mut self.servers, event);
                } else if let Some(pending) = self
                    .pending_channels
                    .iter_mut()
                    .find(|c| c.id == channel.id && c.server_id == channel.server_id)
                {
                    *pending = channel.clone();
                } else {
                    self.pending_channels.push(channel.clone());
                }
                None
            }
        }
    }

    /// Applica i canali in attesa il cui server nel frattempo è diventato noto.
    fn flush_pending_channels(&mut self) {
        let mut index = 0;
        while index < self.pending_channels.len() {
            let channel = self.pending_channels[index].clone();
            if self.servers.iter().any(|s| s.id == channel.server_id) {
                self.pending_channels.remove(index);
                apply_directory_event(
                    &mut self.servers,
                    &DirectoryEvent::UpsertChannel { channel },
                );
            } else {
                index += 1;
            }
        }
    }

    /// Registra un invito creato localmente, evitando duplicati.
    pub fn add_invite(&mut self, invite: InviteCode) -> bool {
        if invite.server_id.is_empty() || invite.room.is_empty() || self.invites.contains(&invite) {
            return false;
        }
        self.invites.push(invite);
        true
    }

    /// Rimuove un invito dopo che è stato accettato.
    pub fn take_invite(&mut self, room: &str) -> Option<InviteCode> {
        let index = self.invites.iter().position(|i| i.room == room)?;
        Some(self.invites.remove(index))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::{ChannelInfo, ChannelKind};

    fn server(id: &str) -> ServerInfo {
        ServerInfo {
            id: id.into(),
            name: "Server".into(),
            color: "#fff".into(),
            channels: Vec::new(),
        }
    }

    fn invite(room: &str) -> InviteCode {
        InviteCode {
            server_id: "s".into(),
            channel_id: "s-general".into(),
            room: room.into(),
            server_name: "Server".into(),
            channel_name: "general".into(),
        }
    }

    #[test]
    fn upsert_updates_servers() {
        let mut state = DirectoryState::new();
        state.apply("bob", "me", &DirectoryEvent::UpsertServer { server: server("s") });
        assert_eq!(state.servers.len(), 1);
        let channel = ChannelInfo {
            id: "s-general".into(),
            server_id: "s".into(),
            name: "general".into(),
            kind: ChannelKind::Text,
            room: "chat-s-general".into(),
            description: String::new(),
        };
        state.apply("bob", "me", &DirectoryEvent::UpsertChannel { channel });
        assert_eq!(state.servers[0].channels.len(), 1);
    }

    #[test]
    fn orphan_channel_is_applied_when_server_arrives() {
        let mut state = DirectoryState::new();
        let channel = ChannelInfo {
            id: "s-general".into(),
            server_id: "s".into(),
            name: "general".into(),
            kind: ChannelKind::Text,
            room: "chat-s-general".into(),
            description: String::new(),
        };
        state.apply("bob", "me", &DirectoryEvent::UpsertChannel { channel });
        assert!(state.servers.is_empty());
        state.apply("bob", "me", &DirectoryEvent::UpsertServer { server: server("s") });
        assert_eq!(state.servers.len(), 1);
        assert_eq!(state.servers[0].channels.len(), 1);
        assert_eq!(state.servers[0].channels[0].id, "s-general");
    }

    #[test]
    fn snapshot_only_for_requester() {
        let mut state = DirectoryState::new();
        state.servers.push(server("s"));
        let own = state.apply(
            "bob",
            "me",
            &DirectoryEvent::RequestSnapshot {
                requester: "me".into(),
            },
        );
        assert!(own.is_none());
        let other = state.apply(
            "bob",
            "me",
            &DirectoryEvent::RequestSnapshot {
                requester: "bob".into(),
            },
        );
        assert!(matches!(other, Some(DirectoryEvent::Snapshot { requester, servers }) if requester == "bob" && servers.len() == 1));
    }

    #[test]
    fn invites_are_deduplicated_and_can_be_taken() {
        let mut state = DirectoryState::new();
        assert!(state.add_invite(invite("chat-x")));
        assert!(!state.add_invite(invite("chat-x")));
        assert_eq!(state.invites.len(), 1);
        let taken = state.take_invite("chat-x");
        assert_eq!(taken.map(|i| i.channel_name), Some("general".into()));
        assert!(state.invites.is_empty());
    }

    #[test]
    fn persistent_snapshot_replaces_stale_directory_and_invites() {
        let mut state = DirectoryState::new();
        state.servers.push(server("stale"));
        state.invites.push(invite("stale-room"));
        state.pending_channels.push(ChannelInfo {
            id: "orphan".into(),
            server_id: "missing".into(),
            name: "orphan".into(),
            kind: ChannelKind::Text,
            room: String::new(),
            description: String::new(),
        });

        let mut current = server("current");
        current.name = "Nuovo nome".into();
        state.replace_snapshot(vec![current], Vec::new());

        assert_eq!(state.servers.len(), 1);
        assert_eq!(state.servers[0].name, "Nuovo nome");
        assert!(state.invites.is_empty());
        assert!(state.pending_channels.is_empty());
    }
}
