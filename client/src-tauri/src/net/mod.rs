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
use std::collections::{HashMap, VecDeque};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use futures_util::StreamExt;
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use livekit::options::{AudioEncoding, TrackPublishOptions};
use livekit::track::{LocalAudioTrack, LocalTrack, RemoteTrack, TrackSource};
use livekit::webrtc::audio_frame::AudioFrame;
use livekit::webrtc::audio_source::native::NativeAudioSource;
use livekit::webrtc::audio_source::{AudioSourceOptions, RtcAudioSource};
use livekit::webrtc::audio_stream::native::NativeAudioStream;
use livekit::webrtc::video_stream::native::NativeVideoStream;
use livekit::{Room, RoomError, RoomEvent, RoomOptions};
use tauri::Emitter;
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::audio::{
    apply_gain, AudioCapture, AudioControls, AudioError, AudioPlayback, CHANNELS, FRAME_SAMPLES,
    MAX_VOLUME_PERCENT, OPUS_BITRATE_BPS, SAMPLE_RATE,
};
use crate::cloud::CloudClient;
use crate::video::{
    remote_frame_to_jpeg_data_url, ScreenEndedPayload, ScreenFramePayload, PREVIEW_INTERVAL_MS,
};

/// Numero massimo di frame per partecipante in attesa di mix.
const MAX_MIX_FRAMES: usize = 5;

/// Variabile d'ambiente con la chiave LiveKit per il collegamento self-hosted locale.
pub const API_KEY_ENV: &str = "INTERLUDE_LIVEKIT_API_KEY";
/// Variabile d'ambiente con il secret LiveKit per il collegamento self-hosted locale.
pub const API_SECRET_ENV: &str = "INTERLUDE_LIVEKIT_API_SECRET";
/// URL WebSocket del server LiveKit locale (default se la UI non passa `serverUrl`).
pub const LIVEKIT_URL: &str = "ws://localhost:7880";
/// Timeout di connessione a LiveKit: oltre, l'operazione viene interrotta e le
/// risorse liberate invece di restare appese in attesa indefinita.
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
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
    /// Chiave LiveKit locale assente dalla configurazione del processo.
    #[error("chiave LiveKit locale mancante: configura la variabile d'ambiente INTERLUDE_LIVEKIT_API_KEY; per l'uso online configura l'API nelle impostazioni")]
    MissingApiKey,
    /// Secret LiveKit locale assente dalla configurazione del processo.
    #[error("secret LiveKit locale mancante: configura la variabile d'ambiente INTERLUDE_LIVEKIT_API_SECRET; per l'uso online configura l'API nelle impostazioni")]
    MissingApiSecret,
    /// Orologio di sistema precedente all'epoca Unix.
    #[error("orologio di sistema non valido")]
    Clock,
    /// Errore di connessione alla room.
    #[error("connessione a LiveKit fallita: {0}")]
    Connect(RoomError),
    /// Timeout di connessione: il server non ha risposto entro il limite.
    #[error("connessione scaduta dopo {0} s: il server LiveKit non è raggiungibile all'indirizzo configurato (serverUrl)")]
    ConnectTimeout(u64),
    /// Errore nella pubblicazione della traccia audio.
    #[error("publish audio fallito: {0}")]
    Publish(RoomError),
    /// Errore del sottosistema audio.
    #[error("audio: {0}")]
    Audio(#[from] AudioError),
    /// Errore dal servizio di autenticazione/persistenza online.
    #[error("{0}")]
    Cloud(String),
}

/// Grant video LiveKit (permessi sulla room).
#[derive(Debug, Serialize, Deserialize, PartialEq)]
struct VideoGrant {
    room: String,
    #[serde(rename = "roomJoin")]
    room_join: bool,
    #[serde(rename = "canPublish")]
    can_publish: bool,
    #[serde(rename = "canPublishData")]
    can_publish_data: bool,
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
/// Il secret viene letto da [`API_SECRET_ENV`] al momento del join e non è incluso nel binario.
/// Per il servizio online il broker API restituisce direttamente un token temporaneo.
///
/// # Errors
/// `MissingApiKey`/`MissingApiSecret` se le credenziali locali non sono configurate;
/// `InvalidInput` se `identity` o `room` sono vuoti; `Clock` o `Token` in caso di errore interno.
pub fn generate_token(identity: &str, name: &str, room: &str) -> Result<String, NetError> {
    let api_key = std::env::var(API_KEY_ENV)
        .ok()
        .filter(|value| !value.trim().is_empty())
        .ok_or(NetError::MissingApiKey)?;
    let secret = std::env::var(API_SECRET_ENV)
        .ok()
        .filter(|value| !value.trim().is_empty())
        .ok_or(NetError::MissingApiSecret)?;
    generate_token_with_credentials(identity, name, room, &api_key, &secret)
}

fn generate_token_with_credentials(
    identity: &str,
    name: &str,
    room: &str,
    api_key: &str,
    secret: &str,
) -> Result<String, NetError> {
    if identity.trim().is_empty() {
        return Err(NetError::InvalidInput("identity vuota"));
    }
    if room.trim().is_empty() {
        return Err(NetError::InvalidInput("room vuota"));
    }
    let now = now_secs()?;
    let claims = Claims {
        iss: api_key.to_owned(),
        sub: identity.to_owned(),
        name: name.to_owned(),
        nbf: now,
        exp: now + TOKEN_TTL_SECS,
        video: VideoGrant {
            room: room.to_owned(),
            room_join: true,
            can_publish: true,
            can_publish_data: true,
            can_subscribe: true,
        },
    };
    let token = encode(
        &Header::new(Algorithm::HS256),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )?;
    Ok(token)
}

/// Risolve l'indirizzo del server LiveKit dal parametro opzionale `serverUrl`.
///
/// Contratto per la UI: `None`/vuoto → [`LIVEKIT_URL`] (localhost, comportamento
/// storico); un valore fornito deve essere un URL WebSocket completo
/// (`ws://host:7880` oppure `wss://host`), senza spazi. In modalità self-hosted
/// locale il server deve usare le variabili [`API_KEY_ENV`] e [`API_SECRET_ENV`].
///
/// # Errors
/// `InvalidInput` se il valore fornito non è un URL `ws://`/`wss://` valido.
pub fn resolve_server_url(server_url: Option<&str>) -> Result<String, NetError> {
    let raw = server_url.map(str::trim).filter(|s| !s.is_empty());
    let Some(raw) = raw else {
        return Ok(LIVEKIT_URL.to_owned());
    };
    let host = raw
        .strip_prefix("wss://")
        .or_else(|| raw.strip_prefix("ws://"))
        .unwrap_or("");
    let host_part = host.split('/').next().unwrap_or("");
    if host_part.is_empty() || raw.contains(char::is_whitespace) {
        return Err(NetError::InvalidInput(
            "serverUrl non valido: usare un indirizzo ws:// o wss://, es. ws://192.168.1.10:7880",
        ));
    }
    Ok(raw.to_owned())
}

/// Si connette alla room con timeout ([`CONNECT_TIMEOUT`]).
///
/// Allo scadere il future di connessione viene droppato (tentativo abortito)
/// e viene restituito [`NetError::ConnectTimeout`]: nessuna risorsa resta appesa.
///
/// # Errors
/// `ConnectTimeout` allo scadere del timeout, `Connect` per gli altri errori LiveKit.
pub async fn connect_room(
    server_url: &str,
    token: &str,
) -> Result<(Room, mpsc::UnboundedReceiver<RoomEvent>), NetError> {
    match tokio::time::timeout(
        CONNECT_TIMEOUT,
        Room::connect(server_url, token, RoomOptions::default()),
    )
    .await
    {
        Ok(Ok(pair)) => Ok(pair),
        Ok(Err(e)) => Err(NetError::Connect(e)),
        Err(_) => Err(NetError::ConnectTimeout(CONNECT_TIMEOUT.as_secs())),
    }
}

/// Volumi per partecipante, espressi in percentuale (0-200).
pub type PeerVolumes = Arc<Mutex<HashMap<String, u32>>>;

/// Restituisce il volume di un partecipante, 100% se non impostato.
fn peer_volume(volumes: &PeerVolumes, identity: &str) -> u32 {
    volumes
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .get(identity)
        .copied()
        .unwrap_or(100)
        .min(MAX_VOLUME_PERCENT)
}

/// Notifica alla UI che una condivisione remota è terminata.
fn emit_screen_ended(app: &tauri::AppHandle, track_sid: &str) {
    if let Err(_error) = app.emit(
        "lightchat-screen-ended",
        ScreenEndedPayload {
            track_sid: track_sid.to_owned(),
        },
    ) {
        log::warn!("evento lightchat-screen-ended non emesso");
    }
}

fn mark_screen_ended(ended: &Mutex<bool>) -> bool {
    let mut guard = match ended.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    if *guard {
        false
    } else {
        *guard = true;
        true
    }
}

fn screen_is_ended(ended: &Mutex<bool>) -> bool {
    match ended.lock() {
        Ok(guard) => *guard,
        Err(poisoned) => *poisoned.into_inner(),
    }
}

fn emit_screen_ended_once(app: &tauri::AppHandle, track_sid: &str, ended: &Mutex<bool>) {
    if mark_screen_ended(ended) {
        emit_screen_ended(app, track_sid);
    }
}

/// Sessione di chiamata attiva: room LiveKit + cattura microfono + playback remoto.
pub struct CallSession {
    room: Arc<Room>,
    capture: AudioCapture,
    // Tenuto in vita per la durata della chiamata (il Drop ferma lo stream).
    _playback: AudioPlayback,
    tasks: Vec<JoinHandle<()>>,
    deafened: Arc<AtomicBool>,
    peer_volumes: PeerVolumes,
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
    /// Per-participant playback volume (0-200%).
    #[serde(rename = "volume")]
    pub volume_percent: u32,
}

impl CallSession {
    /// Returns the current room participants and their speaking state.
    pub fn participants(&self) -> Vec<VoicePeer> {
        let local = self.room.local_participant();
        let local_id = local.identity().to_string();
        let local_volume = peer_volume(&self.peer_volumes, &local_id);
        let mut peers = vec![VoicePeer {
            identity: local_id,
            name: local.name(),
            speaking: local.is_speaking(),
            local: true,
            volume_percent: local_volume,
        }];
        peers.extend(self.room.remote_participants().into_values().map(|peer| {
            let identity = peer.identity().to_string();
            let volume_percent = peer_volume(&self.peer_volumes, &identity);
            VoicePeer {
                identity,
                name: peer.name(),
                speaking: peer.is_speaking(),
                local: false,
                volume_percent,
            }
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
    pub async fn connect(
        app: tauri::AppHandle,
        identity: &str,
        name: &str,
        room_name: &str,
        controls: AudioControls,
        input_device: &str,
        output_device: &str,
        server_url: Option<&str>,
        cloud: Option<CloudClient>,
    ) -> Result<Self, NetError> {
        let (server_url, token) = match cloud {
            Some(cloud) => {
                let credentials = cloud
                    .livekit_credentials(identity, name, room_name)
                    .await
                    .map_err(NetError::Cloud)?;
                let server_url = resolve_server_url(Some(&credentials.livekit_url))?;
                (server_url, credentials.token)
            }
            None => {
                let token = generate_token(identity, name, room_name)?;
                (resolve_server_url(server_url)?, token)
            }
        };

        let (room, events) = connect_room(&server_url, &token).await?;
        let room = Arc::new(room);

        let deafened = Arc::new(AtomicBool::new(false));
        let peer_volumes: PeerVolumes = Arc::new(Mutex::new(HashMap::new()));
        match Self::setup_media(
            app,
            &room,
            events,
            Arc::clone(&deafened),
            controls,
            Arc::clone(&peer_volumes),
            input_device,
            output_device,
        )
        .await
        {
            Ok((capture, playback, tasks)) => Ok(Self {
                room,
                capture,
                _playback: playback,
                tasks,
                deafened,
                peer_volumes,
            }),
            Err(e) => {
                let _ = room.close().await;
                Err(e)
            }
        }
    }

    async fn setup_media(
        app: tauri::AppHandle,
        room: &Arc<Room>,
        mut events: mpsc::UnboundedReceiver<RoomEvent>,
        deafened: Arc<AtomicBool>,
        controls: AudioControls,
        peer_volumes: PeerVolumes,
        input_device: &str,
        output_device: &str,
    ) -> Result<(AudioCapture, AudioPlayback, Vec<JoinHandle<()>>), NetError> {
        let playback = AudioPlayback::start_with_device(controls.clone(), output_device)?;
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
        let capture = AudioCapture::start_with_device(frame_tx, controls.clone(), input_device)?;

        let pump = tokio::spawn(async move {
            while let Some(frame) = frame_rx.recv().await {
                let af = AudioFrame {
                    data: Cow::Borrowed(&frame),
                    sample_rate: SAMPLE_RATE,
                    num_channels: CHANNELS,
                    samples_per_channel: FRAME_SAMPLES as u32,
                };
                if let Err(_e) = source.capture_frame(&af).await {
                    log::warn!("capture_frame fallito");
                }
            }
        });

        // Mixer: somma i frame remoti applicando il volume individuale.
        let (mix_tx, mut mix_rx) = mpsc::channel::<(String, Vec<i16>)>(CAPTURE_CHANNEL_CAP);
        let mixer_sink = sink.clone();
        let mixer_volumes = Arc::clone(&peer_volumes);
        let mixer = tokio::spawn(async move {
            let mut buffers: HashMap<String, VecDeque<i16>> = HashMap::new();
            while let Some((identity, samples)) = mix_rx.recv().await {
                if samples.is_empty() {
                    continue;
                }
                let len = samples.len();
                let entry = buffers.entry(identity).or_insert_with(VecDeque::new);
                entry.extend(samples);
                let cap = FRAME_SAMPLES * MAX_MIX_FRAMES;
                while entry.len() > cap {
                    entry.pop_front();
                }
                let mut mixed = vec![0i32; len];
                for (peer, buffer) in buffers.iter_mut() {
                    if buffer.len() < len {
                        continue;
                    }
                    let gain = peer_volume(&mixer_volumes, peer);
                    for slot in mixed.iter_mut() {
                        if let Some(sample) = buffer.pop_front() {
                            *slot += i32::from(apply_gain(sample, gain));
                        }
                    }
                }
                let frame: Vec<i16> = mixed
                    .into_iter()
                    .map(|v| v.clamp(i32::from(i16::MIN), i32::from(i16::MAX)) as i16)
                    .collect();
                mixer_sink.push(&frame);
            }
        });

        // Eventi room: audio remoto -> mixer -> playback;
        // video screenshare remoto -> anteprime JPEG throttled verso la UI.
        let events_task = tokio::spawn(async move {
            let mut active_screen_sids: HashMap<String, Arc<Mutex<bool>>> = HashMap::new();
            while let Some(event) = events.recv().await {
                match event {
                    RoomEvent::TrackSubscribed {
                        track,
                        publication,
                        participant,
                    } => match track {
                        RemoteTrack::Audio(audio) => {
                            let identity = participant.identity().to_string();
                            let mix_tx = mix_tx.clone();
                            let deafened = Arc::clone(&deafened);
                            tokio::spawn(async move {
                                let mut stream = NativeAudioStream::new(
                                    audio.rtc_track(),
                                    SAMPLE_RATE as i32,
                                    CHANNELS as i32,
                                );
                                while let Some(frame) = stream.next().await {
                                    if !deafened.load(Ordering::Relaxed) {
                                        let _ = mix_tx
                                            .send((identity.clone(), frame.data.into_owned()))
                                            .await;
                                    }
                                }
                            });
                        }
                        RemoteTrack::Video(video) if publication.source() == TrackSource::Screenshare => {
                            let track_sid = publication.sid().to_string();
                            let ended = Arc::new(Mutex::new(false));
                            active_screen_sids.insert(track_sid.clone(), Arc::clone(&ended));
                            let participant_identity = participant.identity().to_string();
                            let participant_name = participant.name();
                            let app = app.clone();
                            tokio::spawn(async move {
                                let mut stream = NativeVideoStream::new(video.rtc_track());
                                let mut last_sent: Option<Instant> = None;
                                let mut scratch_bgra: Vec<u8> = Vec::new();
                                let mut scratch_rgb: Vec<u8> = Vec::new();
                                while let Some(frame) = stream.next().await {
                                    if screen_is_ended(&ended) {
                                        break;
                                    }
                                    if last_sent.map_or(false, |t| {
                                        t.elapsed() < Duration::from_millis(PREVIEW_INTERVAL_MS)
                                    }) {
                                        continue;
                                    }
                                    match remote_frame_to_jpeg_data_url(
                                        &*frame.buffer,
                                        &mut scratch_bgra,
                                        &mut scratch_rgb,
                                    ) {
                                        Ok(Some(data_url)) => {
                                            let is_ended = match ended.lock() {
                                                Ok(guard) => guard,
                                                Err(poisoned) => poisoned.into_inner(),
                                            };
                                            if *is_ended {
                                                break;
                                            }
                                            if let Err(_error) = app.emit(
                                                "lightchat-screen-frame",
                                                ScreenFramePayload {
                                                    track_sid: track_sid.clone(),
                                                    participant_identity: participant_identity.clone(),
                                                    participant_name: participant_name.clone(),
                                                    data_url,
                                                },
                                            ) {
                                                log::warn!("evento lightchat-screen-frame non emesso");
                                            }
                                            drop(is_ended);
                                            last_sent = Some(Instant::now());
                                        }
                                        Ok(None) => {}
                                        Err(_error) => {
                                            log::debug!("anteprima schermo remota saltata")
                                        }
                                    }
                                }
                                emit_screen_ended_once(&app, &track_sid, &ended);
                            });
                        }
                        _ => {}
                    },
                    RoomEvent::TrackUnsubscribed { publication, .. }
                    | RoomEvent::TrackUnpublished { publication, .. } => {
                        if publication.source() == TrackSource::Screenshare {
                            let track_sid = publication.sid().to_string();
                            if let Some(ended) = active_screen_sids.remove(&track_sid) {
                                emit_screen_ended_once(&app, &track_sid, &ended);
                            }
                        }
                    }
                    RoomEvent::Disconnected { .. } => {
                        log::info!("room disconnessa");
                        for (track_sid, ended) in active_screen_sids.drain() {
                            emit_screen_ended_once(&app, &track_sid, &ended);
                        }
                        // Non chiudere il loop: l'SDK può riconnettere da solo
                        // ed emettere nuovi TrackSubscribed. Il loop termina
                        // quando il canale eventi si chiude (room chiusa).
                    }
                    _ => log::debug!("room event ignored"),
                }
            }
        });

        Ok((capture, playback, vec![pump, mixer, events_task]))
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

    /// Restituisce la room LiveKit, usata per pubblicare tracce aggiuntive (es. schermo).
    pub fn room(&self) -> Arc<Room> {
        Arc::clone(&self.room)
    }

    /// Imposta il volume di un partecipante remoto (0-200%).
    ///
    /// Il volume viene memorizzato anche se il partecipante non è ancora
    /// presente nella mappa remota (slider mosso durante il join): alla
    /// comparsa userà il valore scelto invece di tornare al 100%.
    pub fn set_peer_volume(&self, identity: &str, percent: u32) {
        if identity.trim().is_empty() {
            return;
        }
        let mut guard = self.peer_volumes.lock().unwrap_or_else(|p| p.into_inner());
        guard.insert(identity.to_owned(), percent.min(MAX_VOLUME_PERCENT));
    }

    /// Chiude la chiamata: ferma la cattura, termina i task e lascia la room.
    pub async fn disconnect(mut self) {
        self.capture.stop();
        for t in &self.tasks {
            t.abort();
        }
        if let Err(_e) = self.room.close().await {
            log::warn!("chiusura room fallita");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use jsonwebtoken::{decode, DecodingKey, Validation};

    const TEST_SECRET: &str = "unit-test-only-secret-not-for-deployment";
    const TEST_API_KEY: &str = "unit-test-only-api-key";

    fn decode_claims(token: &str) -> Result<Claims, jsonwebtoken::errors::Error> {
        let mut v = Validation::new(Algorithm::HS256);
        v.validate_nbf = true;
        decode::<Claims>(token, &DecodingKey::from_secret(TEST_SECRET.as_bytes()), &v)
            .map(|d| d.claims)
    }

    #[test]
    fn server_url_defaults_to_localhost() {
        assert_eq!(resolve_server_url(None).ok().as_deref(), Some(LIVEKIT_URL));
        assert_eq!(resolve_server_url(Some("")).ok().as_deref(), Some(LIVEKIT_URL));
        assert_eq!(resolve_server_url(Some("  ")).ok().as_deref(), Some(LIVEKIT_URL));
    }

    #[test]
    fn server_url_accepts_ws_and_wss() {
        assert_eq!(
            resolve_server_url(Some("ws://192.168.1.10:7880")).ok().as_deref(),
            Some("ws://192.168.1.10:7880")
        );
        assert_eq!(
            resolve_server_url(Some("  wss://chat.example.com  ")).ok().as_deref(),
            Some("wss://chat.example.com")
        );
    }

    #[test]
    fn server_url_rejects_invalid_values() {
        assert!(resolve_server_url(Some("http://localhost:7880")).is_err());
        assert!(resolve_server_url(Some("ws://")).is_err());
        assert!(resolve_server_url(Some("wss://")).is_err());
        assert!(resolve_server_url(Some("localhost:7880")).is_err());
        assert!(resolve_server_url(Some("ws://local host:7880")).is_err());
    }

    #[test]
    fn peer_volume_defaults_to_full_scale() {
        let volumes: PeerVolumes = Arc::new(Mutex::new(HashMap::new()));
        assert_eq!(peer_volume(&volumes, "bob"), 100);
        if let Ok(mut guard) = volumes.lock() {
            guard.insert("bob".into(), 55);
        }
        assert_eq!(peer_volume(&volumes, "bob"), 55);
    }

    #[test]
    fn remote_screen_end_is_emitted_once() {
        let ended = Mutex::new(false);
        assert!(mark_screen_ended(&ended));
        assert!(!mark_screen_ended(&ended));
        assert!(screen_is_ended(&ended));
    }

    #[test]
    fn token_roundtrip_has_expected_claims() -> Result<(), NetError> {
        let token = generate_token_with_credentials(
            "alice",
            "Alice",
            "stanza-1",
            TEST_API_KEY,
            TEST_SECRET,
        )?;
        let claims = decode_claims(&token)?;
        assert_eq!(claims.iss, TEST_API_KEY);
        assert_eq!(claims.sub, "alice");
        assert_eq!(claims.name, "Alice");
        assert_eq!(claims.video.room, "stanza-1");
        assert!(claims.video.room_join && claims.video.can_publish && claims.video.can_subscribe);
        assert_eq!(claims.exp - claims.nbf, TOKEN_TTL_SECS);
        Ok(())
    }

    #[test]
    fn token_is_signed_with_hs256() -> Result<(), NetError> {
        let token = generate_token_with_credentials("bob", "Bob", "r", TEST_API_KEY, TEST_SECRET)?;
        let header = jsonwebtoken::decode_header(&token)?;
        assert_eq!(header.alg, Algorithm::HS256);
        Ok(())
    }

    #[test]
    fn token_rejected_with_wrong_secret() -> Result<(), NetError> {
        let token = generate_token_with_credentials("bob", "Bob", "r", TEST_API_KEY, TEST_SECRET)?;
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
            generate_token_with_credentials("  ", "x", "r", TEST_API_KEY, TEST_SECRET),
            Err(NetError::InvalidInput(_))
        ));
        assert!(matches!(
            generate_token_with_credentials("a", "x", "", TEST_API_KEY, TEST_SECRET),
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
            can_publish_data: true,
        };
        let json = serde_json::to_string(&g)?;
        assert!(json.contains("\"roomJoin\":true"));
        assert!(json.contains("\"canPublish\":true"));
        assert!(json.contains("\"canPublishData\":true"));
        assert!(json.contains("\"canSubscribe\":false"));
        Ok(())
    }
}
