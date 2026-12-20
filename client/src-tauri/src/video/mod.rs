use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use livekit::options::{
    compute_appropriate_encoding, TrackPublishOptions, VideoCodec, VideoEncoding,
};
use livekit::prelude::*;
use livekit::track::{LocalTrack, LocalVideoTrack, TrackSource};
use livekit::webrtc::desktop_capturer::{
    CaptureError, DesktopCaptureSourceType, DesktopCapturer, DesktopCapturerOptions,
};
use livekit::webrtc::native::yuv_helper::{argb_to_i420, i420_to_bgra};
use livekit::webrtc::video_frame::{I420Buffer, VideoBuffer, VideoFrame, VideoRotation};
use livekit::webrtc::video_source::native::NativeVideoSource;
use livekit::webrtc::video_source::{RtcVideoSource, VideoResolution};
use serde::Serialize;
use thiserror::Error;

/// Massimo lato lungo catturato (limita CPU/RAM/bitrate).
const MAX_CAPTURE_EDGE: u32 = 1920;
/// FPS massimo accettato dalla UI/comando.
const MAX_FPS: u32 = 60;
/// FPS minimo per evitare divisioni strane.
const MIN_FPS: u32 = 1;
/// Larghezza massima dell'anteprima remota inviata alla UI (limita CPU/RAM).
pub const PREVIEW_MAX_WIDTH: u32 = 1280;
/// Intervallo minimo tra due anteprime remote (5 fps bastano per leggere lo schermo).
pub const PREVIEW_INTERVAL_MS: u64 = 200;
/// Qualità JPEG dell'anteprima remota (1-100): compromesso leggibilità/dimensione.
pub const PREVIEW_JPEG_QUALITY: u8 = 70;

/// Payload dell'evento Tauri `lightchat-screen-frame`.
#[derive(Clone, Debug, Serialize)]
pub struct ScreenFramePayload {
    /// SID della traccia remota.
    #[serde(rename = "trackSid")]
    pub track_sid: String,
    /// Identità LiveKit del partecipante che condivide.
    #[serde(rename = "participantIdentity")]
    pub participant_identity: String,
    /// Nome visualizzato del partecipante che condivide.
    #[serde(rename = "participantName")]
    pub participant_name: String,
    /// Frame in formato `data:image/jpeg;base64,...`.
    #[serde(rename = "dataUrl")]
    pub data_url: String,
}

/// Payload dell'evento Tauri `lightchat-screen-ended`.
#[derive(Clone, Debug, Serialize)]
pub struct ScreenEndedPayload {
    /// SID della traccia remota terminata.
    #[serde(rename = "trackSid")]
    pub track_sid: String,
}

/// Errori della condivisione schermo.
#[derive(Debug, Error)]
pub enum VideoError {
    /// Parametro non valido.
    #[error("parametro non valido: {0}")]
    InvalidInput(&'static str),
    /// Il capturer di sistema non è disponibile.
    #[error("cattura schermo non disponibile su questo sistema")]
    Unavailable,
    /// La sorgente richiesta non esiste.
    #[error("sorgente schermo non trovata")]
    SourceNotFound,
    /// Errore durante la pubblicazione della traccia.
    #[error("publish schermo fallito: {0}")]
    Publish(RoomError),
    /// Errore durante la rimozione della traccia.
    #[error("unpublish schermo fallito: {0}")]
    Unpublish(RoomError),
    /// Il thread di cattura non è partito.
    #[error("thread cattura non avviato: {0}")]
    Thread(String),
    /// Conversione frame non valida.
    #[error("frame non valido: {0}")]
    Frame(&'static str),
}

/// Tipo di sorgente condivisibile.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ShareKind {
    /// Intero schermo/monitor.
    Screen,
    /// Singola finestra.
    Window,
}

impl ShareKind {
    /// Converte il valore stringa inviato dal frontend.
    pub fn parse(value: &str) -> Result<Self, VideoError> {
        match value {
            "screen" => Ok(Self::Screen),
            "window" => Ok(Self::Window),
            _ => Err(VideoError::InvalidInput("tipo sorgente non valido")),
        }
    }

    fn as_source_type(self) -> DesktopCaptureSourceType {
        match self {
            Self::Screen => DesktopCaptureSourceType::Screen,
            Self::Window => DesktopCaptureSourceType::Window,
        }
    }
}

/// Sorgente selezionabile dall'interfaccia.
#[derive(Debug, Clone, Serialize)]
pub struct ShareSource {
    /// Identificatore usato da DesktopCapturer.
    pub id: String,
    /// Nome leggibile (titolo finestra o monitor).
    pub title: String,
    /// Tipo sorgente.
    pub kind: ShareKind,
}

/// Stato corrente della condivisione.
#[derive(Debug, Clone, Serialize, Default)]
pub struct ShareStatus {
    /// Indica se una condivisione è attiva.
    pub active: bool,
    /// Etichetta mostrata in UI.
    pub label: String,
    /// Tipo sorgente.
    pub kind: Option<ShareKind>,
    /// Larghezza inviata.
    pub width: u32,
    /// Altezza inviata.
    pub height: u32,
    /// FPS nominali.
    pub fps: u32,
}

/// Frame BGRA copiato dal callback del capturer.
struct CapturedFrame {
    width: i32,
    height: i32,
    stride: u32,
    bytes: Vec<u8>,
}

struct CaptureFinished(Arc<AtomicBool>);

impl Drop for CaptureFinished {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Release);
    }
}

/// Sessione di condivisione attiva.
pub struct ScreenShareSession {
    stop: Arc<AtomicBool>,
    finished: Arc<AtomicBool>,
    handle: Option<thread::JoinHandle<()>>,
    track_sid: TrackSid,
    room: Arc<Room>,
    status: ShareStatus,
}

impl ScreenShareSession {
    /// Avvia cattura e pubblicazione della sorgente selezionata.
    ///
    /// # Errors
    /// Ritorna errore se la sorgente non esiste o la pubblicazione LiveKit fallisce.
    pub async fn start(
        room: Arc<Room>,
        source_id: &str,
        kind: ShareKind,
        label: String,
        fps: u32,
        max_height: u32,
    ) -> Result<Self, VideoError> {
        let fps = normalize_fps(fps);
        // `max_height` è il limite di altezza richiesto dalla UI (720p/1080p);
        // la larghezza resta comunque limitata da MAX_CAPTURE_EDGE.
        let max_height = max_height.clamp(240, 1080);
        let source_id_u64 = source_id
            .parse::<u64>()
            .map_err(|_| VideoError::InvalidInput("id sorgente non valido"))?;

        let (actual_label, width, height) = {
            let capturer = DesktopCapturer::new(DesktopCapturerOptions::new(kind.as_source_type()))
                .ok_or(VideoError::Unavailable)?;
            let source = capturer
                .get_source_list()
                .into_iter()
                .find(|s| s.id() == source_id_u64)
                .ok_or(VideoError::SourceNotFound)?;
            let title = source.title();
            let label = if label.trim().is_empty() { title } else { label };
            // Dimensione iniziale conservativa: verrà adattata al primo frame.
            let (w, h) = initial_size_for_kind(kind, max_height);
            (label, w, h)
        };

        let resolution = VideoResolution {
            width: width as u32,
            height: height as u32,
        };
        let native_source = NativeVideoSource::new(resolution, true);
        let video_encoding = screen_share_encoding(width, height, fps);
        let track = LocalVideoTrack::create_video_track(
            "screenshare",
            RtcVideoSource::Native(native_source.clone()),
        );
        let publication = room
            .local_participant()
            .publish_track(
                LocalTrack::Video(track),
                TrackPublishOptions {
                    source: TrackSource::Screenshare,
                    video_codec: VideoCodec::H264,
                    video_encoding: Some(video_encoding),
                    ..Default::default()
                },
            )
            .await
            .map_err(VideoError::Publish)?;

        let stop = Arc::new(AtomicBool::new(false));
        let stop_thread = Arc::clone(&stop);
        let finished = Arc::new(AtomicBool::new(false));
        let finished_thread = Arc::clone(&finished);
        let thread_label = actual_label.clone();
        let handle = match thread::Builder::new()
            .name("lightchat-screen".into())
            .spawn(move || {
                let _finished = CaptureFinished(finished_thread);
                let result = capture_loop(
                    stop_thread,
                    source_id_u64,
                    kind,
                    fps,
                    max_height,
                    native_source,
                );
                if let Err(e) = result {
                    log::warn!("screen share '{thread_label}' terminata: {e}");
                }
            }) {
            Ok(handle) => handle,
            Err(e) => {
                // Non lasciare una traccia pubblicata senza cattura.
                let _ = room
                    .local_participant()
                    .unpublish_track(&publication.sid())
                    .await;
                return Err(VideoError::Thread(e.to_string()));
            }
        };

        Ok(Self {
            stop,
            finished,
            handle: Some(handle),
            track_sid: publication.sid(),
            room,
            status: ShareStatus {
                active: true,
                label: actual_label,
                kind: Some(kind),
                width,
                height,
                fps,
            },
        })
    }

    /// Restituisce lo stato corrente.
    pub fn status(&self) -> ShareStatus {
        let mut status = self.status.clone();
        status.active &= !self.finished.load(Ordering::Acquire);
        status
    }

    /// Returns whether the capture thread has ended by itself.
    pub fn finished_signal(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.finished)
    }

    /// Returns the LiveKit SID of this share track.
    pub fn track_sid(&self) -> String {
        self.track_sid.to_string()
    }

    /// Ferma la cattura e rimuove la traccia dalla room.
    ///
    /// # Errors
    /// Ritorna errore se LiveKit non riesce a rimuovere la pubblicazione.
    pub async fn stop(mut self) -> Result<(), VideoError> {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(handle) = self.handle.take() {
            handle.thread().unpark();
            let joined = tokio::task::spawn_blocking(move || handle.join())
                .await
                .map_err(|e| VideoError::Thread(format!("attesa thread cattura fallita: {e}")))?;
            if joined.is_err() {
                return Err(VideoError::Thread("thread cattura terminato in panic".into()));
            }
        }
        self.room
            .local_participant()
            .unpublish_track(&self.track_sid)
            .await
            .map_err(VideoError::Unpublish)?;
        Ok(())
    }
}

impl Drop for ScreenShareSession {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(handle) = self.handle.take() {
            handle.thread().unpark();
            let _ = handle.join();
        }
        // Best effort: unpublish async non è possibile in Drop; la room chiusa rimuove le tracce.
    }
}

/// Elenca le sorgenti catturabili disponibili.
pub fn list_sources(kind: &str) -> Result<Vec<ShareSource>, VideoError> {
    let kind = ShareKind::parse(kind)?;
    let capturer = DesktopCapturer::new(DesktopCapturerOptions::new(kind.as_source_type()))
        .ok_or(VideoError::Unavailable)?;
    Ok(capturer
        .get_source_list()
        .into_iter()
        .map(|s| ShareSource {
            id: s.id().to_string(),
            title: {
                let t = s.title();
                if t.trim().is_empty() { fallback_title(kind, s.id()) } else { t }
            },
            kind,
        })
        .collect())
}

fn fallback_title(kind: ShareKind, id: u64) -> String {
    match kind {
        ShareKind::Screen => format!("Schermo {id}"),
        ShareKind::Window => format!("Finestra {id}"),
    }
}

fn initial_size_for_kind(kind: ShareKind, max_height: u32) -> (u32, u32) {
    match kind {
        ShareKind::Screen => scale_to_limits(1920, 1080, max_height, MAX_CAPTURE_EDGE),
        ShareKind::Window => scale_to_limits(1280, 720, max_height, MAX_CAPTURE_EDGE),
    }
}

fn capture_loop(
    stop: Arc<AtomicBool>,
    source_id: u64,
    kind: ShareKind,
    fps: u32,
    max_height: u32,
    native_source: NativeVideoSource,
) -> Result<(), VideoError> {
    let mut options = DesktopCapturerOptions::new(kind.as_source_type());
    options.set_include_cursor(true);
    let mut capturer = DesktopCapturer::new(options).ok_or(VideoError::Unavailable)?;

    let source = capturer
        .get_source_list()
        .into_iter()
        .find(|s| s.id() == source_id)
        .ok_or(VideoError::SourceNotFound)?;

    let latest: Arc<Mutex<Option<CapturedFrame>>> = Arc::new(Mutex::new(None));
    let failed = Arc::new(AtomicBool::new(false));
    let cb_failed = Arc::clone(&failed);
    let cb_latest = Arc::clone(&latest);
    capturer.start_capture(Some(source), move |result| {
        if let Err(CaptureError::Permanent) = result {
            // Es. finestra chiusa: il loop smette invece di ripubblicare l'ultimo frame.
            cb_failed.store(true, Ordering::Relaxed);
            return;
        }
        if let Ok(frame) = result {
            let data = frame.data();
            let expected = (frame.stride() as usize).saturating_mul(frame.height().max(0) as usize);
            if data.len() < expected || expected == 0 {
                return;
            }
            let captured = CapturedFrame {
                width: frame.width(),
                height: frame.height(),
                stride: frame.stride(),
                bytes: data[..expected].to_vec(),
            };
            if let Ok(mut slot) = cb_latest.lock() {
                *slot = Some(captured);
            }
        }
    });

    let frame_every = Duration::from_secs_f64(1.0 / f64::from(fps.max(MIN_FPS)));
    let mut next = Instant::now();
    while !stop.load(Ordering::Relaxed) && !failed.load(Ordering::Relaxed) {
        capturer.capture_frame();
        if let Some(frame) = take_latest(&latest) {
            if let Some((scaled, w, h)) = scale_bgra_frame(&frame, max_height) {
                if let Ok(i420) = bgra_to_i420(&scaled, w, h) {
                    let video_frame = VideoFrame {
                        rotation: VideoRotation::VideoRotation0,
                        timestamp_us: 0,
                        frame_metadata: None,
                        buffer: i420,
                    };
                    let _ = native_source.capture_frame(&video_frame);
                }
            }
        }
        next += frame_every;
        let now = Instant::now();
        if next > now {
            while !stop.load(Ordering::Relaxed) {
                let now = Instant::now();
                if now >= next {
                    break;
                }
                thread::park_timeout(next - now);
            }
        } else {
            next = now;
        }
    }
    Ok(())
}

fn normalize_fps(fps: u32) -> u32 {
    fps.clamp(MIN_FPS, MAX_FPS)
}

fn screen_share_encoding(width: u32, height: u32, fps: u32) -> VideoEncoding {
    let mut encoding = compute_appropriate_encoding(true, width, height, VideoCodec::H264);
    encoding.max_framerate = f64::from(fps);
    encoding
}

fn take_latest(latest: &Arc<Mutex<Option<CapturedFrame>>>) -> Option<CapturedFrame> {
    latest.lock().ok().and_then(|mut slot| slot.take())
}

/// Scala una dimensione rispettando limite di altezza (UI: 720p/1080p) e di larghezza.
pub fn scale_to_limits(width: u32, height: u32, max_height: u32, max_width: u32) -> (u32, u32) {
    let w = u64::from(width.max(2));
    let h = u64::from(height.max(2));
    let max_h = u64::from(max_height.max(2));
    let max_w = u64::from(max_width.max(2));
    let (mut nw, mut nh) = (w, h);
    if nh > max_h {
        nw = nw * max_h / nh;
        nh = max_h;
    }
    if nw > max_w {
        nh = nh * max_w / nw;
        nw = max_w;
    }
    let nw = ((nw.max(2) / 2) * 2) as u32;
    let nh = ((nh.max(2) / 2) * 2) as u32;
    (nw.max(2), nh.max(2))
}

fn scale_bgra_frame(frame: &CapturedFrame, max_height: u32) -> Option<(Vec<u8>, u32, u32)> {
    let width = frame.width.max(1) as u32;
    let height = frame.height.max(1) as u32;
    let (out_w, out_h) = scale_to_limits(width, height, max_height, MAX_CAPTURE_EDGE);
    let mut out = vec![0u8; (out_w as usize) * (out_h as usize) * 4];
    let src_stride = frame.stride as usize;
    for y in 0..out_h {
        let src_y = ((y as u64 * height as u64) / out_h as u64) as usize;
        let src_row = src_y * src_stride;
        for x in 0..out_w {
            let src_x = ((x as u64 * width as u64) / out_w as u64) as usize;
            let si = src_row + src_x * 4;
            let di = ((y * out_w + x) * 4) as usize;
            if si + 4 <= frame.bytes.len() && di + 4 <= out.len() {
                out[di..di + 4].copy_from_slice(&frame.bytes[si..si + 4]);
            }
        }
    }
    Some((out, out_w, out_h))
}

/// Converte BGRA (stride = width*4) in I420.
pub fn bgra_to_i420(src_bgra: &[u8], width: u32, height: u32) -> Result<I420Buffer, VideoError> {
    if width == 0 || height == 0 {
        return Err(VideoError::Frame("dimensione nulla"));
    }
    let expected = (width as usize) * (height as usize) * 4;
    if src_bgra.len() < expected {
        return Err(VideoError::Frame("buffer BGRA troppo piccolo"));
    }
    let mut buffer = I420Buffer::with_strides(width, height, width, (width + 1) / 2, (width + 1) / 2);
    let (stride_y, stride_u, stride_v) = buffer.strides();
    let (data_y, data_u, data_v) = buffer.data_mut();
    argb_to_i420(
        src_bgra,
        width * 4,
        data_y,
        stride_y,
        data_u,
        stride_u,
        data_v,
        stride_v,
        width as i32,
        height as i32,
    );
    Ok(buffer)
}

/// Codifica standard Base64 (con padding), senza dipendenze aggiuntive.
pub fn base64_encode(data: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let b = |i: usize| u32::from(*chunk.get(i).unwrap_or(&0));
        let n = (b(0) << 16) | (b(1) << 8) | b(2);
        let push = |out: &mut String, idx: u32| out.push(ALPHABET[idx as usize] as char);
        push(&mut out, (n >> 18) & 63);
        push(&mut out, (n >> 12) & 63);
        out.push(if chunk.len() > 1 { ALPHABET[((n >> 6) & 63) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { ALPHABET[(n & 63) as usize] as char } else { '=' });
    }
    out
}

/// Dimensioni dell'anteprima remota: mai più larghe di `PREVIEW_MAX_WIDTH`.
pub fn preview_dimensions(width: u32, height: u32) -> (u32, u32) {
    if width <= PREVIEW_MAX_WIDTH {
        return (width.max(2), height.max(2));
    }
    let scaled_height = (u64::from(height) * u64::from(PREVIEW_MAX_WIDTH) / u64::from(width)).max(2);
    (PREVIEW_MAX_WIDTH, ((scaled_height / 2) * 2).max(2) as u32)
}

/// Converte un frame remoto in `data:image/jpeg;base64,...` per la UI.
///
/// I buffer `bgra`/`rgb` sono riutilizzati dal chiamante tra un frame e l'altro
/// per evitare allocazioni ripetute. Ritorna `Ok(None)` per frame senza dimensioni.
pub fn remote_frame_to_jpeg_data_url(
    buffer: &dyn VideoBuffer,
    scratch_bgra: &mut Vec<u8>,
    scratch_rgb: &mut Vec<u8>,
) -> Result<Option<String>, VideoError> {
    let width = buffer.width();
    let height = buffer.height();
    if width == 0 || height == 0 {
        return Ok(None);
    }
    let mut i420 = buffer.to_i420();
    let (target_w, target_h) = preview_dimensions(i420.width(), i420.height());
    if target_w != i420.width() || target_h != i420.height() {
        i420 = i420.scale(target_w as i32, target_h as i32);
    }
    let (width, height) = (i420.width(), i420.height());
    if width == 0 || height == 0 || width > u32::from(u16::MAX) || height > u32::from(u16::MAX) {
        return Err(VideoError::Frame("dimensioni anteprima non valide"));
    }
    let (stride_y, stride_u, stride_v) = i420.strides();
    let (data_y, data_u, data_v) = i420.data();
    let expected_bgra = (width as usize) * (height as usize) * 4;
    scratch_bgra.resize(expected_bgra, 0);
    i420_to_bgra(
        data_y,
        stride_y,
        data_u,
        stride_u,
        data_v,
        stride_v,
        scratch_bgra,
        width * 4,
        width as i32,
        height as i32,
    );
    let expected_rgb = (width as usize) * (height as usize) * 3;
    scratch_rgb.resize(expected_rgb, 0);
    for (rgb, bgra) in scratch_rgb.chunks_exact_mut(3).zip(scratch_bgra.chunks_exact(4)) {
        rgb[0] = bgra[2];
        rgb[1] = bgra[1];
        rgb[2] = bgra[0];
    }
    let mut jpeg: Vec<u8> = Vec::with_capacity(expected_rgb / 8);
    let encoder = jpeg_encoder::Encoder::new(&mut jpeg, PREVIEW_JPEG_QUALITY);
    encoder
        .encode(scratch_rgb, width as u16, height as u16, jpeg_encoder::ColorType::Rgb)
        .map_err(|_| VideoError::Frame("codifica JPEG anteprima fallita"))?;
    Ok(Some(format!("data:image/jpeg;base64,{}", base64_encode(&jpeg))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bgra_conversion_rejects_small_buffer() {
        let err = bgra_to_i420(&[0u8; 3], 2, 2).unwrap_err().to_string();
        assert!(err.contains("BGRA"));
    }

    #[test]
    fn share_fps_clamps_to_supported_range() {
        assert_eq!(normalize_fps(0), MIN_FPS);
        assert_eq!(normalize_fps(15), 15);
        assert_eq!(normalize_fps(30), 30);
        assert_eq!(normalize_fps(60), 60);
        assert_eq!(normalize_fps(120), MAX_FPS);
    }

    #[test]
    fn scale_to_limits_respects_height_and_width() {
        assert_eq!(scale_to_limits(3840, 2160, 1080, 1920), (1920, 1080));
        assert_eq!(scale_to_limits(3840, 2160, 720, 1920), (1280, 720));
        assert_eq!(scale_to_limits(800, 600, 1080, 1920), (800, 600));
        assert_eq!(scale_to_limits(600, 2400, 1080, 1920), (270, 1080));
    }

    #[test]
    fn screen_share_accepts_and_publishes_up_to_60_fps() {
        assert_eq!(normalize_fps(15), 15);
        assert_eq!(normalize_fps(30), 30);
        assert_eq!(normalize_fps(60), 60);
        assert_eq!(normalize_fps(120), 60);

        let encoding = screen_share_encoding(1920, 1080, 60);
        assert_eq!(encoding.max_framerate, 60.0);
        assert!(encoding.max_bitrate > 0);
    }

    #[test]
    fn base64_matches_known_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"M"), "TQ==");
        assert_eq!(base64_encode(b"Ma"), "TWE=");
        assert_eq!(base64_encode(b"Man"), "TWFu");
        assert_eq!(base64_encode(&[0xFF, 0xD8, 0xFF]), "/9j/");
    }

    #[test]
    fn preview_dimensions_cap_width() {
        assert_eq!(preview_dimensions(3840, 2160), (1280, 720));
        assert_eq!(preview_dimensions(1280, 720), (1280, 720));
        assert_eq!(preview_dimensions(800, 601), (800, 601));
    }

    #[test]
    fn remote_frame_encodes_jpeg_data_url() {
        let frame = I420Buffer::new_black(16, 16);
        let mut bgra = Vec::new();
        let mut rgb = Vec::new();
        let url = remote_frame_to_jpeg_data_url(&frame, &mut bgra, &mut rgb)
            .ok()
            .flatten()
            .unwrap_or_default();
        // Prefisso Base64 dell'SOI JPEG (FF D8 FF).
        assert!(url.starts_with("data:image/jpeg;base64,/9j/"), "prefisso inatteso: {url}");
    }

    #[test]
    fn screen_payloads_use_ui_field_names() -> Result<(), serde_json::Error> {
        let frame = ScreenFramePayload {
            track_sid: "TR1".into(),
            participant_identity: "alice".into(),
            participant_name: "Alice".into(),
            data_url: "data:image/jpeg;base64,/9j/".into(),
        };
        let json = serde_json::to_string(&frame)?;
        assert!(json.contains("\"trackSid\":\"TR1\""));
        assert!(json.contains("\"participantIdentity\":\"alice\""));
        assert!(json.contains("\"dataUrl\":\"data:image/jpeg;base64,/9j/\""));
        let ended = serde_json::to_string(&ScreenEndedPayload { track_sid: "TR1".into() })?;
        assert_eq!(ended, "{\"trackSid\":\"TR1\"}");
        Ok(())
    }
}
