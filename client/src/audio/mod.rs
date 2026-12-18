use anyhow::{Context, Result};
use livekit::{
    prelude::{LocalAudioTrack, LocalTrack, Room, TrackPublishOptions, TrackSource},
    PlatformAudio,
};

/// Starts platform microphone capture and publishes it to the room.
pub async fn publish_microphone(room: &Room) -> Result<PlatformAudio> {
    let platform_audio = PlatformAudio::new()
        .context("could not initialize microphone and speaker audio")?;
    let track = LocalAudioTrack::create_audio_track("microphone", platform_audio.rtc_source());
    let options = TrackPublishOptions { source: TrackSource::Microphone, ..Default::default() };
    room.local_participant()
        .publish_track(LocalTrack::Audio(track), options)
        .await
        .context("could not publish microphone track")?;
    Ok(platform_audio)
}
