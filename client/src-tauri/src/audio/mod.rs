//! Audio I/O di LightChat: cattura microfono, playback remoto, priorita' dei thread.
//!
//! # Architettura
//!
//! ```text
//! microfono --cpal--> [thread RT "audio-in"] --mpsc(Vec<i16>, 960 campioni)--> net (LiveKit)
//! net (LiveKit) --NativeAudioStream--> PlaybackSink --VecDeque--> [thread RT "audio-out"] --cpal--> casse
//! ```
//!
//! # Opus, bitrate e DTX
//!
//! Il crate `livekit` (libwebrtc) contiene gia' l'encoder Opus: `NativeAudioSource`
//! accetta PCM i16 e lo codifica internamente. Una seconda codifica Opus lato nostro
//! sarebbe CPU sprecata e non sarebbe nemmeno iniettabile nella pipeline. Quindi:
//! - qui produciamo frame PCM 48 kHz / mono / 16 bit da 20 ms (960 campioni);
//! - bitrate 24 kbps e DTX si configurano nelle `TrackPublishOptions` (vedi `net`);
//! - da muti inviamo frame di zeri: l'encoder rileva il silenzio e, con DTX attivo,
//!   smette di trasmettere pacchetti audio (solo comfort-noise sporadico).
//!
//! # Stima risorse (stime, da misurare con il profiler sul target reale)
//!
//! - RAM: ~1-2 MB per questo modulo (buffer playback max 200 ms = 19 KB + stack cpal).
//! - CPU: <0.5% di un core per cattura + playback; la codifica Opus (in `livekit`)
//!   aggiunge ~1-2%.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc as std_mpsc, Arc, Mutex};
use std::thread::{self, JoinHandle};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{
    SampleFormat, SampleRate, SizedSample, Stream, StreamConfig, SupportedStreamConfig,
    SupportedStreamConfigRange,
};
use thiserror::Error;
use thread_priority::{set_current_thread_priority, ThreadPriority};
use tokio::sync::mpsc;

/// Frequenza di campionamento della pipeline (Hz).
pub const SAMPLE_RATE: u32 = 48_000;
/// Numero di canali della pipeline (mono).
pub const CHANNELS: u32 = 1;
/// Durata di un frame in millisecondi.
pub const FRAME_MS: u32 = 20;
/// Campioni per frame (48000 * 20 / 1000).
pub const FRAME_SAMPLES: usize = (SAMPLE_RATE as usize * FRAME_MS as usize) / 1000;
/// Bitrate Opus target in bit/s (applicato in fase di publish).
pub const OPUS_BITRATE_BPS: u64 = 24_000;
/// Massimo audio remoto in coda (200 ms): oltre, scartiamo il piu' vecchio per non accumulare latenza.
const MAX_BUFFERED_SAMPLES: usize = SAMPLE_RATE as usize / 5;

/// Errori del sottosistema audio.
#[derive(Debug, Error)]
pub enum AudioError {
    /// Nessun microfono di default disponibile.
    #[error("nessun dispositivo di input audio disponibile")]
    NoInputDevice,
    /// Nessuna uscita audio di default disponibile.
    #[error("nessun dispositivo di output audio disponibile")]
    NoOutputDevice,
    /// Il dispositivo non supporta 48 kHz o un formato campione gestibile.
    #[error("configurazione audio non supportata: {0}")]
    UnsupportedConfig(String),
    /// Errore dello stream cpal.
    #[error("errore stream audio: {0}")]
    Stream(String),
    /// Errore nella creazione/gestione del thread audio.
    #[error("errore thread audio: {0}")]
    Thread(String),
}

/// Livello di priorita' richiesto per un thread.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AudioThreadPriority {
    /// Priorita' massima (time-critical su Windows, massima disponibile altrove).
    Realtime,
    /// Priorita' leggermente ridotta, per UI/rete/logica.
    BelowNormal,
}

/// Applica la priorita' al thread corrente.
///
/// Best effort: su Linux il realtime richiede privilegi (rtkit / `CAP_SYS_NICE`);
/// se il sistema rifiuta, ritorna `Err` e il chiamante prosegue a priorita' normale.
pub fn apply_thread_priority(priority: AudioThreadPriority) -> Result<(), String> {
    #[cfg(windows)]
    let value = match priority {
        AudioThreadPriority::Realtime => {
            ThreadPriority::Os(thread_priority::WinAPIThreadPriority::TimeCritical.into())
        }
        AudioThreadPriority::BelowNormal => {
            ThreadPriority::Os(thread_priority::WinAPIThreadPriority::BelowNormal.into())
        }
    };
    #[cfg(not(windows))]
    let value = match priority {
        AudioThreadPriority::Realtime => ThreadPriority::Max,
        AudioThreadPriority::BelowNormal => ThreadPriority::Min,
    };
    set_current_thread_priority(value).map_err(|e| format!("{e:?}"))
}

/// Conversione di un campione nativo cpal in `i16`.
pub trait ToI16: Copy {
    /// Converte il campione in PCM a 16 bit con segno.
    fn to_i16(self) -> i16;
}

impl ToI16 for i16 {
    fn to_i16(self) -> i16 {
        self
    }
}
impl ToI16 for f32 {
    fn to_i16(self) -> i16 {
        (self.clamp(-1.0, 1.0) * 32767.0) as i16
    }
}
impl ToI16 for u16 {
    fn to_i16(self) -> i16 {
        (self as i32 - 32768) as i16
    }
}

/// Conversione da `i16` al formato campione nativo del dispositivo di output.
pub trait FromI16: Copy {
    /// Converte un campione PCM a 16 bit nel formato nativo.
    fn from_i16(v: i16) -> Self;
}

impl FromI16 for i16 {
    fn from_i16(v: i16) -> Self {
        v
    }
}
impl FromI16 for f32 {
    fn from_i16(v: i16) -> Self {
        v as f32 / 32768.0
    }
}
impl FromI16 for u16 {
    fn from_i16(v: i16) -> Self {
        (v as i32 + 32768) as u16
    }
}

/// Mixa un frame interleaved (un campione per canale) in un singolo campione mono.
///
/// Un frame vuoto produce 0.
pub fn downmix_frame<T: ToI16>(frame: &[T]) -> i16 {
    if frame.is_empty() {
        return 0;
    }
    let sum: i32 = frame.iter().map(|s| s.to_i16() as i32).sum();
    (sum / frame.len() as i32) as i16
}

/// Accumula campioni mono e restituisce un frame completo ogni `frame_len` campioni.
#[derive(Debug)]
pub struct FrameAssembler {
    buf: Vec<i16>,
    frame_len: usize,
}

impl FrameAssembler {
    /// Crea un assembler per frame da `frame_len` campioni.
    pub fn new(frame_len: usize) -> Self {
        Self {
            buf: Vec::with_capacity(frame_len),
            frame_len,
        }
    }

    /// Aggiunge un campione; ritorna `Some(frame)` quando il frame e' completo.
    pub fn push(&mut self, sample: i16) -> Option<Vec<i16>> {
        self.buf.push(sample);
        if self.buf.len() >= self.frame_len {
            Some(std::mem::replace(
                &mut self.buf,
                Vec::with_capacity(self.frame_len),
            ))
        } else {
            None
        }
    }
}

/// Sceglie la configurazione migliore a 48 kHz: preferisce I16, poi F32, poi U16; meno canali possibile.
fn pick_config(ranges: Vec<SupportedStreamConfigRange>) -> Option<SupportedStreamConfig> {
    let rank = |f: SampleFormat| match f {
        SampleFormat::I16 => Some(0u8),
        SampleFormat::F32 => Some(1),
        SampleFormat::U16 => Some(2),
        _ => None,
    };
    ranges
        .into_iter()
        .filter_map(|r| r.try_with_sample_rate(SampleRate(SAMPLE_RATE)))
        .filter_map(|c| rank(c.sample_format()).map(|k| (k, c.channels(), c)))
        .min_by_key(|(k, ch, _)| (*k, *ch))
        .map(|(_, _, c)| c)
}

/// Cattura del microfono: 48 kHz, mono, i16, frame da 20 ms.
///
/// Lo stream cpal vive in un thread dedicato a priorita' REALTIME (su alcune piattaforme
/// `Stream` non e' `Send`). I frame escono su un canale tokio; se il consumatore e' lento,
/// i frame in eccesso vengono scartati (mai bloccare il callback audio).
pub struct AudioCapture {
    muted: Arc<AtomicBool>,
    stop_tx: Option<std_mpsc::Sender<()>>,
    join: Option<JoinHandle<()>>,
}

impl AudioCapture {
    /// Avvia la cattura. Ritorna dopo che lo stream e' partito o ha fallito.
    pub fn start(frame_tx: mpsc::Sender<Vec<i16>>) -> Result<Self, AudioError> {
        let muted = Arc::new(AtomicBool::new(false));
        let (stop_tx, stop_rx) = std_mpsc::channel::<()>();
        let (init_tx, init_rx) = std_mpsc::sync_channel::<Result<(), AudioError>>(1);
        let muted_thread = Arc::clone(&muted);

        let join = thread::Builder::new()
            .name("lightchat-audio-in".into())
            .spawn(move || {
                if let Err(e) = apply_thread_priority(AudioThreadPriority::Realtime) {
                    log::warn!("priorita' realtime input non applicata: {e}");
                }
                match build_input_stream(frame_tx, muted_thread) {
                    Ok(stream) => {
                        let _ = init_tx.send(Ok(()));
                        // Blocca finche' non arriva lo stop (o il sender viene droppato).
                        let _ = stop_rx.recv();
                        drop(stream);
                    }
                    Err(e) => {
                        let _ = init_tx.send(Err(e));
                    }
                }
            })
            .map_err(|e| AudioError::Thread(e.to_string()))?;

        match init_rx.recv() {
            Ok(Ok(())) => Ok(Self {
                muted,
                stop_tx: Some(stop_tx),
                join: Some(join),
            }),
            Ok(Err(e)) => {
                let _ = join.join();
                Err(e)
            }
            Err(_) => Err(AudioError::Thread(
                "il thread audio e' terminato in fase di avvio".into(),
            )),
        }
    }

    /// Attiva/disattiva il muto. Da muti inviamo frame di zeri (DTX li sopprime).
    pub fn set_muted(&self, muted: bool) {
        self.muted.store(muted, Ordering::Relaxed);
    }

    /// Ferma la cattura e attende il thread. Idempotente.
    pub fn stop(&mut self) {
        if let Some(tx) = self.stop_tx.take() {
            let _ = tx.send(());
        }
        if let Some(j) = self.join.take() {
            let _ = j.join();
        }
    }
}

impl Drop for AudioCapture {
    fn drop(&mut self) {
        self.stop();
    }
}

fn build_input_stream(
    frame_tx: mpsc::Sender<Vec<i16>>,
    muted: Arc<AtomicBool>,
) -> Result<Stream, AudioError> {
    let host = cpal::default_host();
    let device = host
        .default_input_device()
        .ok_or(AudioError::NoInputDevice)?;
    let ranges: Vec<_> = device
        .supported_input_configs()
        .map_err(|e| AudioError::Stream(e.to_string()))?
        .collect();
    let supported = pick_config(ranges).ok_or_else(|| {
        AudioError::UnsupportedConfig("il microfono non supporta 48 kHz".into())
    })?;
    let format = supported.sample_format();
    let channels = supported.channels() as usize;
    let config: StreamConfig = supported.config();

    let stream = match format {
        SampleFormat::I16 => make_input::<i16>(&device, &config, channels, frame_tx, muted)?,
        SampleFormat::F32 => make_input::<f32>(&device, &config, channels, frame_tx, muted)?,
        SampleFormat::U16 => make_input::<u16>(&device, &config, channels, frame_tx, muted)?,
        other => {
            return Err(AudioError::UnsupportedConfig(format!(
                "formato campione {other:?}"
            )))
        }
    };
    stream
        .play()
        .map_err(|e| AudioError::Stream(e.to_string()))?;
    Ok(stream)
}

fn make_input<T>(
    device: &cpal::Device,
    config: &StreamConfig,
    channels: usize,
    frame_tx: mpsc::Sender<Vec<i16>>,
    muted: Arc<AtomicBool>,
) -> Result<Stream, AudioError>
where
    T: SizedSample + ToI16 + Send + 'static,
{
    let mut assembler = FrameAssembler::new(FRAME_SAMPLES);
    let ch = channels.max(1);
    device
        .build_input_stream(
            config,
            move |data: &[T], _| {
                let is_muted = muted.load(Ordering::Relaxed);
                for chunk in data.chunks_exact(ch) {
                    let s = if is_muted { 0 } else { downmix_frame(chunk) };
                    if let Some(frame) = assembler.push(s) {
                        // Non bloccante: se il consumatore e' in ritardo, scartiamo il frame.
                        let _ = frame_tx.try_send(frame);
                    }
                }
            },
            |e| log::error!("errore stream input: {e}"),
            None,
        )
        .map_err(|e| AudioError::Stream(e.to_string()))
}

/// Handle clonabile per inviare audio remoto (48 kHz mono i16) al playback.
#[derive(Clone)]
pub struct PlaybackSink {
    buffer: Arc<Mutex<VecDeque<i16>>>,
}

impl PlaybackSink {
    /// Svuota i campioni in attesa di riproduzione.
    pub fn clear(&self) {
        self.buffer.lock().unwrap_or_else(|p| p.into_inner()).clear();
    }

    /// Accoda campioni da riprodurre; se la coda supera 200 ms scarta i piu' vecchi.
    pub fn push(&self, samples: &[i16]) {
        let mut b = self.buffer.lock().unwrap_or_else(|p| p.into_inner());
        b.extend(samples.iter().copied());
        while b.len() > MAX_BUFFERED_SAMPLES {
            b.pop_front();
        }
    }
}

/// Riproduzione dell'audio remoto sul dispositivo di output di default.
///
/// Come per la cattura, lo stream cpal vive in un thread dedicato a priorita' REALTIME.
pub struct AudioPlayback {
    buffer: Arc<Mutex<VecDeque<i16>>>,
    stop_tx: Option<std_mpsc::Sender<()>>,
    join: Option<JoinHandle<()>>,
}

impl AudioPlayback {
    /// Avvia il playback. Ritorna dopo che lo stream e' partito o ha fallito.
    pub fn start() -> Result<Self, AudioError> {
        let buffer: Arc<Mutex<VecDeque<i16>>> =
            Arc::new(Mutex::new(VecDeque::with_capacity(MAX_BUFFERED_SAMPLES)));
        let (stop_tx, stop_rx) = std_mpsc::channel::<()>();
        let (init_tx, init_rx) = std_mpsc::sync_channel::<Result<(), AudioError>>(1);
        let buffer_thread = Arc::clone(&buffer);

        let join = thread::Builder::new()
            .name("lightchat-audio-out".into())
            .spawn(move || {
                if let Err(e) = apply_thread_priority(AudioThreadPriority::Realtime) {
                    log::warn!("priorita' realtime output non applicata: {e}");
                }
                match build_output_stream(buffer_thread) {
                    Ok(stream) => {
                        let _ = init_tx.send(Ok(()));
                        let _ = stop_rx.recv();
                        drop(stream);
                    }
                    Err(e) => {
                        let _ = init_tx.send(Err(e));
                    }
                }
            })
            .map_err(|e| AudioError::Thread(e.to_string()))?;

        match init_rx.recv() {
            Ok(Ok(())) => Ok(Self {
                buffer,
                stop_tx: Some(stop_tx),
                join: Some(join),
            }),
            Ok(Err(e)) => {
                let _ = join.join();
                Err(e)
            }
            Err(_) => Err(AudioError::Thread(
                "il thread audio e' terminato in fase di avvio".into(),
            )),
        }
    }

    /// Restituisce un handle clonabile per alimentare il playback da altri task.
    pub fn sink(&self) -> PlaybackSink {
        PlaybackSink {
            buffer: Arc::clone(&self.buffer),
        }
    }

    /// Ferma il playback e attende il thread. Idempotente.
    pub fn stop(&mut self) {
        if let Some(tx) = self.stop_tx.take() {
            let _ = tx.send(());
        }
        if let Some(j) = self.join.take() {
            let _ = j.join();
        }
    }
}

impl Drop for AudioPlayback {
    fn drop(&mut self) {
        self.stop();
    }
}

fn build_output_stream(buffer: Arc<Mutex<VecDeque<i16>>>) -> Result<Stream, AudioError> {
    let host = cpal::default_host();
    let device = host
        .default_output_device()
        .ok_or(AudioError::NoOutputDevice)?;
    let ranges: Vec<_> = device
        .supported_output_configs()
        .map_err(|e| AudioError::Stream(e.to_string()))?
        .collect();
    let supported = pick_config(ranges).ok_or_else(|| {
        AudioError::UnsupportedConfig("l'uscita audio non supporta 48 kHz".into())
    })?;
    let format = supported.sample_format();
    let channels = supported.channels() as usize;
    let config: StreamConfig = supported.config();

    let stream = match format {
        SampleFormat::I16 => make_output::<i16>(&device, &config, channels, buffer)?,
        SampleFormat::F32 => make_output::<f32>(&device, &config, channels, buffer)?,
        SampleFormat::U16 => make_output::<u16>(&device, &config, channels, buffer)?,
        other => {
            return Err(AudioError::UnsupportedConfig(format!(
                "formato campione {other:?}"
            )))
        }
    };
    stream
        .play()
        .map_err(|e| AudioError::Stream(e.to_string()))?;
    Ok(stream)
}

fn make_output<T>(
    device: &cpal::Device,
    config: &StreamConfig,
    channels: usize,
    buffer: Arc<Mutex<VecDeque<i16>>>,
) -> Result<Stream, AudioError>
where
    T: SizedSample + FromI16 + Send + 'static,
{
    let ch = channels.max(1);
    device
        .build_output_stream(
            config,
            move |data: &mut [T], _| {
                // try_lock: nel callback realtime non si attende mai un lock.
                match buffer.try_lock() {
                    Ok(mut b) => {
                        for frame in data.chunks_mut(ch) {
                            let s = T::from_i16(b.pop_front().unwrap_or(0));
                            for out in frame.iter_mut() {
                                *out = s;
                            }
                        }
                    }
                    Err(_) => {
                        for out in data.iter_mut() {
                            *out = T::from_i16(0);
                        }
                    }
                }
            },
            |e| log::error!("errore stream output: {e}"),
            None,
        )
        .map_err(|e| AudioError::Stream(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frame_size_is_960_samples() {
        assert_eq!(FRAME_SAMPLES, 960);
    }

    #[test]
    fn assembler_emits_frame_every_n_samples() {
        let mut a = FrameAssembler::new(4);
        assert!(a.push(1).is_none());
        assert!(a.push(2).is_none());
        assert!(a.push(3).is_none());
        assert_eq!(a.push(4), Some(vec![1, 2, 3, 4]));
        assert!(a.push(5).is_none());
    }

    #[test]
    fn assembler_full_20ms_frame() {
        let mut a = FrameAssembler::new(FRAME_SAMPLES);
        let mut out = None;
        for i in 0..FRAME_SAMPLES {
            out = a.push(i as i16);
        }
        assert_eq!(out.map(|f| f.len()), Some(FRAME_SAMPLES));
    }

    #[test]
    fn sample_conversions_roundtrip_extremes() {
        assert_eq!(1.0f32.to_i16(), 32767);
        assert_eq!((-1.0f32).to_i16(), -32767);
        assert_eq!(2.0f32.to_i16(), 32767); // clamp
        assert_eq!(0u16.to_i16(), -32768);
        assert_eq!(65535u16.to_i16(), 32767);
        assert_eq!(u16::from_i16(0), 32768);
        assert!((f32::from_i16(16384) - 0.5).abs() < 1e-4);
    }

    #[test]
    fn downmix_averages_channels() {
        assert_eq!(downmix_frame(&[1000i16, 3000i16]), 2000);
        assert_eq!(downmix_frame::<i16>(&[]), 0);
        assert_eq!(downmix_frame(&[i16::MAX, i16::MAX]), i16::MAX);
    }

    #[test]
    fn playback_sink_caps_latency() {
        let buffer = Arc::new(Mutex::new(VecDeque::new()));
        let sink = PlaybackSink {
            buffer: Arc::clone(&buffer),
        };
        sink.push(&vec![7i16; MAX_BUFFERED_SAMPLES + 500]);
        let len = buffer.lock().map(|b| b.len()).unwrap_or(0);
        assert_eq!(len, MAX_BUFFERED_SAMPLES);
    }

    #[test]
    fn muted_flag_is_shared() {
        let flag = Arc::new(AtomicBool::new(false));
        let cap = AudioCapture {
            muted: Arc::clone(&flag),
            stop_tx: None,
            join: None,
        };
        cap.set_muted(true);
        assert!(flag.load(Ordering::Relaxed));
        cap.set_muted(false);
        assert!(!flag.load(Ordering::Relaxed));
    }
}
