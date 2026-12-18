use anyhow::{Context, Result};
use livekit::Room;

/// Sends a room-wide LiveKit chat message.
pub async fn send_chat(room: &Room, text: &str) -> Result<()> {
    room.local_participant()
        .send_chat_message(text.to_owned(), None, None)
        .await
        .context("could not send chat message")?;
    Ok(())
}

