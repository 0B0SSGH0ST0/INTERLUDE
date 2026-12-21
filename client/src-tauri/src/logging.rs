//! File logging for the desktop client.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024;
const ARCHIVE_COUNT: usize = 4;

struct RotatingLog {
    path: PathBuf,
    file: Option<File>,
    bytes: u64,
    max_bytes: u64,
}

impl RotatingLog {
    fn open(path: PathBuf, max_bytes: u64) -> io::Result<Self> {
        if let Some(directory) = path.parent() {
            fs::create_dir_all(directory)?;
        }
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        let bytes = file.metadata()?.len();
        Ok(Self {
            path,
            file: Some(file),
            bytes,
            max_bytes: max_bytes.max(1),
        })
    }

    fn write_line(&mut self, line: &[u8]) -> io::Result<()> {
        if self.bytes > 0 && self.bytes.saturating_add(line.len() as u64) > self.max_bytes {
            self.rotate()?;
        }
        let file = self.file.as_mut().ok_or_else(|| {
            io::Error::new(io::ErrorKind::BrokenPipe, "file di log non disponibile")
        })?;
        file.write_all(line)?;
        self.bytes = self.bytes.saturating_add(line.len() as u64);
        Ok(())
    }

    fn rotate(&mut self) -> io::Result<()> {
        if let Some(mut file) = self.file.take() {
            file.flush()?;
        }
        remove_if_present(&archive_path(&self.path, ARCHIVE_COUNT))?;
        for index in (1..ARCHIVE_COUNT).rev() {
            let source = archive_path(&self.path, index);
            let destination = archive_path(&self.path, index + 1);
            if source.exists() {
                remove_if_present(&destination)?;
                fs::rename(source, destination)?;
            }
        }
        let first_archive = archive_path(&self.path, 1);
        if self.path.exists() {
            remove_if_present(&first_archive)?;
            fs::rename(&self.path, first_archive)?;
        }
        self.file = Some(OpenOptions::new().create(true).append(true).open(&self.path)?);
        self.bytes = 0;
        Ok(())
    }
}

fn archive_path(path: &Path, index: usize) -> PathBuf {
    let name = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("interlude");
    let extension = path.extension().and_then(|value| value.to_str());
    match extension {
        Some(extension) => path.with_file_name(format!("{name}.{index}.{extension}")),
        None => path.with_file_name(format!("{name}.{index}")),
    }
}

fn remove_if_present(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

struct FileLogger {
    writer: Mutex<RotatingLog>,
}

impl log::Log for FileLogger {
    fn enabled(&self, metadata: &log::Metadata<'_>) -> bool {
        is_app_target(metadata.target()) && metadata.level() <= log::max_level()
    }

    fn log(&self, record: &log::Record<'_>) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_millis())
            .unwrap_or_default();
        let message = record
            .args()
            .to_string()
            .replace('\r', "\\r")
            .replace('\n', "\\n");
        let line = format!(
            "ts_unix_ms={timestamp} level={} target={} message={message}\n",
            record.level(),
            record
                .target()
                .replace('\r', "_")
                .replace('\n', "_")
                .replace(' ', "_")
        );
        if let Ok(mut writer) = self.writer.lock() {
            let _ = writer.write_line(line.as_bytes());
        }
    }

    fn flush(&self) {
        if let Ok(mut writer) = self.writer.lock() {
            if let Some(file) = writer.file.as_mut() {
                let _ = file.flush();
            }
        }
    }
}

fn is_app_target(target: &str) -> bool {
    target == env!("CARGO_CRATE_NAME")
        || target
            .strip_prefix(env!("CARGO_CRATE_NAME"))
            .is_some_and(|suffix| suffix.starts_with("::"))
}

/// Initializes the rotating desktop log under `%LOCALAPPDATA%/INTERLUDE/logs`.
pub fn init() -> Result<PathBuf, String> {
    let directory = log_directory();
    let path = directory.join("interlude.log");
    let writer = RotatingLog::open(path.clone(), MAX_LOG_BYTES)
        .map_err(|error| format!("creazione log INTERLUDE fallita: {error}"))?;
    log::set_boxed_logger(Box::new(FileLogger {
        writer: Mutex::new(writer),
    }))
    .map_err(|_| "logger INTERLUDE già inizializzato".to_owned())?;
    log::set_max_level(if cfg!(debug_assertions) {
        log::LevelFilter::Debug
    } else {
        log::LevelFilter::Info
    });
    Ok(path)
}

fn log_directory() -> PathBuf {
    #[cfg(windows)]
    if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
        return PathBuf::from(local_app_data).join("INTERLUDE").join("logs");
    }

    #[cfg(target_os = "macos")]
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home).join("Library").join("Logs").join("INTERLUDE");
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    if let Some(state_home) = std::env::var_os("XDG_STATE_HOME") {
        return PathBuf::from(state_home).join("interlude").join("logs");
    }

    std::env::temp_dir().join("INTERLUDE").join("logs")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rotates_log_and_keeps_recent_records() {
        let directory = std::env::temp_dir().join(format!(
            "interlude-log-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&directory);
        let path = directory.join("interlude.log");
        let mut writer = match RotatingLog::open(path.clone(), 8) {
            Ok(writer) => writer,
            Err(error) => panic!("apertura log test fallita: {error}"),
        };

        assert!(writer.write_line(b"first\n").is_ok());
        assert!(writer.write_line(b"second\n").is_ok());
        assert!(writer.write_line(b"third\n").is_ok());

        let current = fs::read_to_string(&path).unwrap_or_default();
        let archive = fs::read_to_string(archive_path(&path, 1)).unwrap_or_default();
        assert_eq!(current, "third\n");
        assert_eq!(archive, "second\n");
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn excludes_dependency_log_targets() {
        let crate_target = env!("CARGO_CRATE_NAME");
        assert!(is_app_target(crate_target));
        assert!(is_app_target(&format!("{crate_target}::audio")));
        assert!(!is_app_target("livekit_signaling"));
        assert!(!is_app_target("interlude_evil"));
    }
}
