//! Rete di LightChat: token LiveKit, connessione alla room, publish/subscribe audio.
//!
//! # Flusso
//!
//! ```text
//! generate_token() -> Room::connect() -> publish track "microphone" (Opus 24 kbps, DTX)
//!                                     -> evento TrackSubscribed -> NativeAudioStream -> PlaybackSink
//! ```
//!
//! # Stima risorse (stime, da misurare sul target reale)
//!
//! - RAM: ~15-25 MB per libwebrtc + room attiva (la WebView di Tauri e' a parte).
//! - CPU: ~1-3% di un core per una chiamata 1:1 (Opus a 24 kbps + SRTP).
//! - Banda: ~30 kbps per direzione in parlato (24 kbps + overhead RTP), ~0 in silenzio con DTX.

use std::borrow::Cow;
use std::sync::{Arc, atomic::{AtomicBool, Ordering}};
use std::time::{SystemTime, UNIX_EPOCH};

use futures_util::StreamExt;
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use livekit::options::{AudioEncoding, TrackPublishOptions};
use livekit::track::{LocalAudioTrack, LocalTrack, RemoteTrack, TrackSource};
use livekit::webrtc::audio_frame::AudioFrame;
use livekit::webrtc::audio_source::native::NativeAudioSource;
use livekit::webrtc::audio_source::{AudioSourceOptions, RtcAudioSource};
use livekit::webrtc::audio_stream::native::NativeAudioStream;
use livekit::{Room, RoomError, RoomEvent, RoomOptions};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::audio::{
    AudioCapture, AudioError, AudioPlayback, CHANNELS, FRAME_SAMPLES, OPUS_BITRATE_BPS,
    SAMPLE_RATE,
};

/// API key del server LiveKit locale (solo sviluppo/self-hosted in LAN).
pub const API_KEY: &str = "lightchat_dev_key";
/// API secret del server LiveKit locale (solo sviluppo/self-hosted in LAN).
pub const API_SECRET: &str = "lightchat_dev_secret";
/// URL WebSocket del server LiveKit locale.
pub const LIVEKIT_URL: &str = "ws://localhost:7880";
/// Validita' del token in secondi (serve solo al momento del join).
pub const TOKEN_TTL_SECS: u64 = 3600;
/// Coda interna di NativeAudioSource in ms.
const SOURCE_QUEUE_MS: u32 = 100;
/// Capacita' del canale cattura -> rete (50 frame = 1 s).
const CAPTURE_CHANNEL_CAP: usize = 50;

/// Errori del livello di rete.
#[derive(Debug, Error)]
pub enum NetError {
    /// Parametro non valido (identity o room vuoti).
    #[error("parametro non valido: {0}")]
    InvalidInput(&'static str),
    /// Errore nella firma del token JWT.
    #[error("errore generazione token: {0}")]
    Token(#[from] jsonwebtoken::errors::Error),
    /// Orologio di sistema precedente all'epoca Unix.
    #[error("orologio di sistema non valido")]
    Clock,
    /// Errore di connessione alla room.
    #[error("connessione a LiveKit fallita: {0}")]
    Connect(RoomError),
    /// Errore nella pubblicazione della traccia audio.
    #[error("publish audio fallito: {0}")]
    Publish(RoomError),
    /// Errore del sottosistema audio.
    #[error("audio: {0}")]
    Audio(#[from] AudioError),
}

/// Grant video LiveKit (permessi sulla room).
#[derive(Debug, Serialize, Deserialize, PartialEq)]
struct VideoGrant {
    room: String,
    #[serde(rename = "roomJoin")]
    room_join: bool,
    #[serde(rename = "canPublish")]
    can_publish: bool,
    #[serde(rename = "canSubscribe")]
    can_subscribe: bool,
}

/// Claim JWT di un access token LiveKit.
#[derive(Debug, Serialize, Deserialize)]
struct Claims {
    iss: String,
    sub: String,
    name: String,
    nbf: u64,
    exp: u64,
    video: VideoGrant,
}

fn now_secs() -> Result<u64, NetError> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .map_err(|_| NetError::Clock)
}

/// Genera un access token LiveKit (JWT HS256) per `identity` nella `room` indicata.
///
/// Rispetto alla firma `generate_token(identity, name)` richiesta, qui c'e' anche `room`:
/// LiveKit rifiuta il join se il grant `video.room` manca.
///
/// # Errors
/// `InvalidInput` se `identity` o `room` sono vuoti, `Clock` o `Token` in caso di errore interno.
pub fn generate_token(identity: &str, name: &str, room: &str) -> Result<String, NetError> {
    if identity.trim().is_empty() {
        return Err(NetError::InvalidInput("identity vuota"));
    }
    if room.trim().is_empty() {
        return Err(NetError::InvalidInput("room vuota"));
    }
    let now = now_secs()?;
    let claims = Claims {
        iss: API_KEY.to_owned(),
        sub: identity.to_owned(),
        name: name.to_owned(),
        nbf: now,
        exp: now + TOKEN_TTL_SECS,
        video: VideoGrant {
            room: room.to_owned(),
            room_join: true,
            can_publish: true,
            can_subscribe: true,
        },
    };
    let token = encode(
        &Header::new(Algorithm::HS256),
        &claims,
        &EncodingKey::from_secret(API_SECRET.as_bytes()),
    )?;
    Ok(token)
}

/// Sessione di chiamata attiva: room LiveKit + cattura microfono + playback remoto.
pub struct CallSession {
    room: Arc<Room>,
    capture: AudioCapture,
    // Tenuto in vita per la durata della chiamata (il Drop ferma lo stream).
    _playback: AudioPlayback,
    tasks: Vec<JoinHandle<()>>,
    deafened: Arc<AtomicBool>,
}

/// A participant currently visible in the voice room.
#[derive(Serialize)]
pub struct VoicePeer {
    /// LiveKit participant identity.
    pub identity: String,
    /// Display name supplied by the participant.
    pub name: String,
    /// Whether LiveKit reports this participant as speaking.
    pub speaking: bool,
    /// Whether this is the local participant.
    pub local: bool,
}

impl CallSession {
    /// Returns the current room participants and their speaking state.
    pub fn participants(&self) -> Vec<VoicePeer> {
        let local = self.room.local_participant();
        let mut peers = vec![VoicePeer {
            identity: local.identity().to_string(),
            name: local.name(),
            speaking: local.is_speaking(),
            local: true,
        }];
        peers.extend(self.room.remote_participants().into_values().map(|peer| VoicePeer {
            identity: peer.identity().to_string(),
            name: peer.name(),
            speaking: peer.is_speaking(),
            local: false,
        }));
        peers
    }
    /// Si connette alla room, pubblica il microfono e sottoscrive l'audio remoto.
    ///
    /// La traccia viene pubblicata con Opus a 24 kbps e DTX attivo.
    ///
    /// # Errors
    /// Ritorna `NetError` se token, connessione, audio o publish falliscono; in tal caso
    /// le risorse gia' acquisite vengono rilasciate.
    pub async fn connect(identity: &str, name: &str, room_name: &str) -> Result<Self, NetError> {
        let token = generate_token(identity, name, room_name)?;

        let (room, events) = Room::connect(LIVEKIT_URL, &token, RoomOptions::default())
            .await
            .map_err(NetError::Connect)?;
        let room = Arc::new(room);

        let deafened = Arc::new(AtomicBool::new(false));
        match Self::setup_media(&room, events, Arc::clone(&deafened)).await {
            Ok((capture, playback, tasks)) => Ok(Self {
                room,
                capture,
                _playback: playback,
                tasks,
                deafened,
            }),
            Err(e) => {
                let _ = room.close().await;
                Err(e)
            }
        }
    }

    async fn setup_media(
        room: &Arc<Room>,
        mut events: mpsc::UnboundedReceiver<RoomEvent>,
        deafened: Arc<AtomicBool>,
    ) -> Result<(AudioCapture, AudioPlayback, Vec<JoinHandle<()>>), NetError> {
        let playback = AudioPlayback::start()?;
        let sink = playback.sink();

        // Sorgente PCM nativa: libwebrtc codifica Opus internamente.
        // NB: AEC/NS/AGC di libwebrtc non hanno il segnale di riferimento perche' il playback
        // passa da cpal: per evitare eco usare le cuffie (AEC dedicata e' fuori scope M1).
        let source = NativeAudioSource::new(
            AudioSourceOptions {
                echo_cancellation: true,
                noise_suppression: true,
                auto_gain_control: true,
                ..Default::default()
            },
            SAMPLE_RATE,
            CHANNELS,
            SOURCE_QUEUE_MS,
        );
        let track = LocalAudioTrack::create_audio_track(
            "microphone",
            RtcAudioSource::Native(source.clone()),
        );
        room.local_participant()
            .publish_track(
                LocalTrack::Audio(track),
                TrackPublishOptions {
                    source: TrackSource::Microphone,
                    dtx: true,
                    audio_encoding: Some(AudioEncoding {
                        max_bitrate: OPUS_BITRATE_BPS,
                    }),
                    ..Default::default()
                },
            )
            .await
            .map_err(NetError::Publish)?;

        // Cattura -> rete.
        let (frame_tx, mut frame_rx) = mpsc::channel::<Vec<i16>>(CAPTURE_CHANNEL_CAP);
        let capture = AudioCapture::start(frame_tx)?;

        let pump = tokio::spawn(async move {
            while let Some(frame) = frame_rx.recv().await {
                let af = AudioFrame {
                    data: Cow::Borrowed(&frame),
                    sample_rate: SAMPLE_RATE,
                    num_channels: CHANNELS,
                    samples_per_channel: FRAME_SAMPLES as u32,
                };
                if let Err(e) = source.capture_frame(&af).await {
                    log::warn!("capture_frame fallito: {e}");
                }
            }
        });

        // Eventi room: sottoscrizione audio remoto -> playback.
        let events_task = tokio::spawn(async move {
            while let Some(event) = events.recv().await {
                match event {
                    RoomEvent::TrackSubscribed { track, .. } => {
                        if let RemoteTrack::Audio(audio) = track {
                            let sink = sink.clone();
                            let deafened = Arc::clone(&deafened);
                            tokio::spawn(async move {
                                let mut stream = NativeAudioStream::new(
                                    audio.rtc_track(),
                                    SAMPLE_RATE as i32,
                                    CHANNELS as i32,
                                );
                                while let Some(frame) = stream.next().await {
                                    if !deafened.load(Ordering::Relaxed) {
                                        sink.push(&frame.data);
                                    }
                                }
                            });
                        }
                    }
                    RoomEvent::Disconnected { .. } => {
                        log::info!("room disconnessa");
                        break;
                    }
                    other => log::debug!("room event: {other:?}"),
                }
            }
        });

        Ok((capture, playback, vec![pump, events_task]))
    }

    /// Attiva/disattiva il muto del microfono (con DTX nessun dato audio in silenzio).
    pub fn set_muted(&self, muted: bool) {
        self.capture.set_muted(muted);
    }

    /// Attiva o disattiva la riproduzione delle tracce remote.
    pub fn set_deafened(&self, deafened: bool) {
        self.deafened.store(deafened, Ordering::Relaxed);
        if deafened {
            self._playback.sink().clear();
        }
    }

    /// Chiude la chiamata: ferma la cattura, termina i task e lascia la room.
    pub async fn disconnect(mut self) {
        self.capture.stop();
        for t in &self.tasks {
            t.abort();
        }
        if let Err(e) = self.room.close().await {
            log::warn!("chiusura room: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use jsonwebtoken::{decode, DecodingKey, Validation};

    fn decode_claims(token: &str) -> Result<Claims, jsonwebtoken::errors::Error> {
        let mut v = Validation::new(Algorithm::HS256);
        v.validate_nbf = true;
        decode::<Claims>(token, &DecodingKey::from_secret(API_SECRET.as_bytes()), &v)
            .map(|d| d.claims)
    }

    #[test]
    fn token_roundtrip_has_expected_claims() -> Result<(), NetError> {
        let token = generate_token("alice", "Alice", "stanza-1")?;
        let claims = decode_claims(&token)?;
        assert_eq!(claims.iss, API_KEY);
        assert_eq!(claims.sub, "alice");
        assert_eq!(claims.name, "Alice");
        assert_eq!(claims.video.room, "stanza-1");
        assert!(claims.video.room_join && claims.video.can_publish && claims.video.can_subscribe);
        assert_eq!(claims.exp - claims.nbf, TOKEN_TTL_SECS);
        Ok(())
    }

    #[test]
    fn token_is_signed_with_hs256() -> Result<(), NetError> {
        let token = generate_token("bob", "Bob", "r")?;
        let header = jsonwebtoken::decode_header(&token)?;
        assert_eq!(header.alg, Algorithm::HS256);
        Ok(())
    }

    #[test]
    fn token_rejected_with_wrong_secret() -> Result<(), NetError> {
        let token = generate_token("bob", "Bob", "r")?;
        let res = decode::<Claims>(
            &token,
            &DecodingKey::from_secret(b"altro_secret"),
            &Validation::new(Algorithm::HS256),
        );
        assert!(res.is_err());
        Ok(())
    }

    #[test]
    fn empty_identity_or_room_is_rejected() {
        assert!(matches!(
            generate_token("  ", "x", "r"),
            Err(NetError::InvalidInput(_))
        ));
        assert!(matches!(
            generate_token("a", "x", ""),
            Err(NetError::InvalidInput(_))
        ));
    }

    #[test]
    fn video_grant_uses_livekit_field_names() -> Result<(), serde_json::Error> {
        let g = VideoGrant {
            room: "r".into(),
            room_join: true,
            can_publish: true,
            can_subscribe: false,
        };
        let json = serde_json::to_string(&g)?;
        assert!(json.contains("\"roomJoin\":true"));
        assert!(json.contains("\"canPublish\":true"));
        assert!(json.contains("\"canSubscribe\":false"));
        Ok(())
    }
}
