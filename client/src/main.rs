mod audio;
mod video;
mod net;
mod ui;

use anyhow::{Context, Result};
use livekit::{Room, RoomEvent, RoomOptions};
use tokio::io::{AsyncBufReadExt, BufReader};

#[tokio::main]
async fn main() -> Result<()> {
    let url = std::env::var("LIGHTCHAT_LIVEKIT_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:7880".to_owned());
    let token = std::env::var("LIGHTCHAT_LIVEKIT_TOKEN")
        .context("set LIGHTCHAT_LIVEKIT_TOKEN to a participant JWT before starting LightChat")?;

    ui::show_startup(&url);
    let (room, mut events) = Room::connect(&url, &token, RoomOptions::default())
        .await
        .context("could not connect to the LiveKit room")?;
    let _platform_audio = audio::publish_microphone(&room).await?;
    ui::show_connected();
    ui::show_video_status(video::status());

    let stdin = BufReader::new(tokio::io::stdin());
    let mut lines = stdin.lines();
    loop {
        tokio::select! {
            event = events.recv() => {
                match event {
                    Some(RoomEvent::ChatMessage { message, participant }) => {
                        let sender = participant.as_ref()
                            .map(|p| p.identity().to_string())
                            .unwrap_or_else(|| "unknown".to_owned());
                        ui::show_message(&sender, &message.message);
                    }
                    Some(RoomEvent::Disconnected { reason }) => {
                        ui::show_status(&format!("Disconnected: {reason:?}"));
                        break;
                    }
                    Some(_) => {}
                    None => break,
                }
            }
            line = lines.next_line() => {
                match line.context("could not read terminal input")? {
                    Some(text) if text.trim() == "/quit" => break,
                    Some(text) if !text.trim().is_empty() => net::send_chat(&room, text.trim()).await?,
                    Some(_) => {}
                    None => break,
                }
            }
            _ = tokio::signal::ctrl_c() => break,
        }
    }
    ui::show_status("Leaving room…");
    room.close().await.context("could not leave the LiveKit room")?;
    Ok(())
}


