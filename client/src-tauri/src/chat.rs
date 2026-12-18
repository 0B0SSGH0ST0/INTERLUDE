//! Text chat over a separate LiveKit room, independent of microphone capture.
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use livekit::{DataPacket, Room, RoomEvent, RoomOptions};
use serde::{Deserialize, Serialize};
use tokio::task::JoinHandle;

use crate::net::{generate_token, LIVEKIT_URL};

const TOPIC: &str = "lightchat.text.v1";

fn validate_text(text: &str, id: &str) -> bool {
    !text.is_empty() && text.chars().count() <= 4000 && id.len() <= 128
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Message {
    pub id: String,
    pub name: String,
    pub text: String,
    pub room: String,
    #[serde(default, rename = "replyTo")]
    pub reply_to: Option<String>,
}

pub struct ChatConnection {
    room: Arc<Room>,
    room_name: String,
    name: String,
    events: JoinHandle<()>,
    incoming: Arc<Mutex<VecDeque<Message>>>,
}

impl ChatConnection {
    /// Connects to the text room and forwards incoming messages to the UI.
    pub async fn connect(room_name: String, identity: String, name: String) -> Result<Self, String> {
        let token = generate_token(&identity, &name, &room_name).map_err(|e| e.to_string())?;
        let (room, mut events) = Room::connect(LIVEKIT_URL, &token, RoomOptions::default())
            .await.map_err(|e| e.to_string())?;
        let event_room = room_name.clone();
        let incoming = Arc::new(Mutex::new(VecDeque::new()));
        let pending = Arc::clone(&incoming);
        let events = tokio::spawn(async move {
            while let Some(event) = events.recv().await {
                match event {
                    RoomEvent::DataReceived { payload, topic, .. } if topic.as_deref() == Some(TOPIC) => {
                        if payload.len() > 16384 { continue; }
                        if let Ok(mut message) = serde_json::from_slice::<Message>(&payload) {
                            if message.text.chars().count() > 4000 || message.id.len() > 128 || message.name.len() > 128 || message.reply_to.as_ref().is_some_and(|id| id.len() > 128) { continue; }
                            message.room = event_room.clone();
                            if let Ok(mut queue) = pending.lock() {
                                if queue.len() >= 500 { queue.pop_front(); }
                                queue.push_back(message);
                            }
                        }
                    }
                    RoomEvent::Disconnected { .. } => {
                        break;
                    }
                    _ => {}
                }
            }
        });
        Ok(Self { room: Arc::new(room), room_name, name, events, incoming })
    }

    /// Publishes a text message and returns the local copy for display.
    pub async fn send(&self, id: String, text: String, reply_to: Option<String>) -> Result<Message, String> {
        let text = text.trim().to_owned();
        if !validate_text(&text, &id) || reply_to.as_ref().is_some_and(|id| id.len() > 128) {
            return Err("Il messaggio deve contenere da 1 a 4000 caratteri".into());
        }
        let message = Message { id, name: self.name.clone(), text, room: self.room_name.clone(), reply_to };
        let payload = serde_json::to_vec(&message).map_err(|e| e.to_string())?;
        self.room.local_participant().publish_data(DataPacket {
            payload, topic: Some(TOPIC.into()), reliable: true, ..Default::default()
        }).await.map_err(|e| e.to_string())?;
        Ok(message)
    }

    /// Returns queued messages and whether the room event loop is still running.
    pub fn poll(&self) -> Result<(Vec<Message>, bool), String> {
        let mut queue = self.incoming.lock().map_err(|e| e.to_string())?;
        Ok((queue.drain(..).collect(), !self.events.is_finished()))
    }

    /// Stops forwarding events and closes the room.
    pub async fn close(self) {
        self.events.abort();
        if let Err(e) = self.room.close().await { log::warn!("Chat close: {e}"); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_message_length() {
        assert!(validate_text("Ciao", "id"));
        assert!(!validate_text("", "id"));
        assert!(!validate_text(&"è".repeat(4001), "id"));
        assert!(!validate_text("Ciao", &"x".repeat(129)));
    }

    #[test]
    fn message_roundtrip() -> Result<(), serde_json::Error> {
        let message = Message { id: "1".into(), name: "Alice".into(), text: "Ciao".into(), room: "chat-general".into(), reply_to: Some("0".into()) };
        let encoded = serde_json::to_vec(&message)?;
        let decoded: Message = serde_json::from_slice(&encoded)?;
        assert_eq!(decoded.text, "Ciao");
        assert_eq!(decoded.room, "chat-general");
        assert_eq!(decoded.reply_to.as_deref(), Some("0"));
        Ok(())
    }
}
