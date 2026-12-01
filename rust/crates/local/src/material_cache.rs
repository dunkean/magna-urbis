//! Opaque material records shared by launches of the desktop application.

use super::{ApiResult, Reply};
use std::{
    env::var_os,
    fs::{self, File, FileTimes, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, SystemTime},
};

const BUDGET: u64 = 256 * 1024 * 1024;
const MAX_RECORD: usize = 4 * 1024 * 1024;
const KEY_LEN: usize = 64;
const HEADER_LEN: usize = 72;
pub(crate) const MAX_BODY: usize = KEY_LEN + MAX_RECORD;
const APP_ID: &str = "community.magna-urbis.v2.desktop";
static CACHE: Mutex<()> = Mutex::new(());
static NEXT_FILE: AtomicU64 = AtomicU64::new(0);

pub(crate) const PREFIX: &str = "/terrain/material/cache/";

pub(crate) fn handle(op: &str, body: &[u8]) -> ApiResult<Reply> {
    let directory = directory().ok_or("Desktop material cache directory is unavailable.")?;
    let _guard = CACHE
        .lock()
        .map_err(|_| "Desktop material cache is unavailable.")?;
    let body = apply(op, body, &directory)?;
    Ok(Reply {
        kind: "application/octet-stream",
        body,
    })
}

fn apply(op: &str, body: &[u8], directory: &Path) -> ApiResult<Vec<u8>> {
    let io_error = |error| format!("Desktop material cache: {error}");
    if op == "probe" && body.is_empty() {
        probe(directory).map_err(io_error)?;
        return Ok(Vec::new());
    }
    let (key, bytes) = body
        .split_at_checked(KEY_LEN)
        .ok_or("Missing material cache key.")?;
    let key = std::str::from_utf8(key).map_err(|_| "Invalid material cache key.")?;
    if !valid_key(key) {
        return Err("Invalid material cache key.".into());
    }
    let path = directory.join(key);
    match (op, bytes) {
        ("read", []) => read(&path),
        ("delete", []) => remove(&path).map(|()| Vec::new()),
        ("write", bytes) if valid_record(key, bytes) => {
            write(directory, &path, bytes).map(|()| Vec::new())
        }
        _ => return Err("Invalid material cache operation or payload.".into()),
    }
    .map_err(io_error)
}

fn valid_key(key: &str) -> bool {
    key.len() == KEY_LEN
        && key
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn valid_record(key: &str, bytes: &[u8]) -> bool {
    (HEADER_LEN..=MAX_RECORD).contains(&bytes.len())
        && &bytes[..4] == b"MTC1"
        && u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize == bytes.len() - HEADER_LEN
        && bytes[8..40]
            .iter()
            .zip(key.as_bytes().chunks_exact(2))
            .all(|(&byte, hex)| {
                let digit = |b| if b <= b'9' { b - b'0' } else { b - b'a' + 10 };
                byte == digit(hex[0]) * 16 + digit(hex[1])
            })
}

fn directory() -> Option<PathBuf> {
    if let Some(path) = var_os("MAGNA_MATERIAL_CACHE_DIR").filter(|path| !path.is_empty()) {
        return Some(path.into());
    }
    if let Some(path) = var_os("MAGNA_RUNTIME_CACHE").filter(|path| !path.is_empty()) {
        return Some(PathBuf::from(path).join("material-tiles-v1"));
    }
    let path = if cfg!(windows) {
        PathBuf::from(var_os("LOCALAPPDATA")?)
    } else if cfg!(target_os = "macos") {
        PathBuf::from(var_os("HOME")?)
            .join("Library")
            .join("Caches")
    } else {
        var_os("XDG_CACHE_HOME")
            .filter(|path| Path::new(path).is_absolute())
            .map(PathBuf::from)
            .or_else(|| var_os("HOME").map(|home| PathBuf::from(home).join(".cache")))?
    };
    Some(path.join(APP_ID).join("material-tiles-v1"))
}

fn read(path: &Path) -> io::Result<Vec<u8>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if !metadata.is_file() => return Ok(Vec::new()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
        Ok(_) => {}
    }
    let file = match File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let len = file.metadata()?.len();
    if len == 0 || len > MAX_RECORD as u64 {
        return Ok(Vec::new());
    }
    let mut bytes = Vec::with_capacity(len as usize);
    (&file).take(len + 1).read_to_end(&mut bytes)?;
    if bytes.len() != len as usize {
        return Ok(Vec::new());
    }
    if let Ok(touch) = OpenOptions::new().write(true).open(path) {
        let _ = touch.set_times(FileTimes::new().set_modified(SystemTime::now()));
    }
    Ok(bytes)
}

fn probe(directory: &Path) -> io::Result<()> {
    fs::create_dir_all(directory)?;
    let (mut file, temp) = temporary_file(directory)?;
    let result = file.write_all(&[0]).and_then(|()| file.sync_all());
    drop(file);
    result.and(remove(&temp))
}

fn write(directory: &Path, path: &Path, bytes: &[u8]) -> io::Result<()> {
    fs::create_dir_all(directory)?;
    let limit = BUDGET - bytes.len() as u64;
    evict(directory, path, limit)?;
    match commit(directory, path, bytes) {
        Err(error)
            if matches!(
                error.kind(),
                io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded
            ) =>
        {
            evict(
                directory,
                path,
                limit.saturating_sub(bytes.len() as u64).min(BUDGET / 2),
            )?;
            commit(directory, path, bytes)
        }
        result => result,
    }?;
    evict(directory, path, limit)
}

fn temporary_file(directory: &Path) -> io::Result<(File, PathBuf)> {
    let sequence = NEXT_FILE.fetch_add(1, Ordering::Relaxed);
    let stamp = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let temp = directory.join(format!(".{}-{stamp}-{sequence}.tmp", std::process::id()));
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map(|file| (file, temp))
}

fn commit(directory: &Path, path: &Path, bytes: &[u8]) -> io::Result<()> {
    let (mut file, temp) = temporary_file(directory)?;
    let written = file.write_all(bytes).and_then(|()| file.sync_all());
    drop(file);
    let result = written.and_then(|()| fs::rename(&temp, path));
    if result.is_err() {
        let _ = remove(&temp);
    }
    result
}

fn evict(directory: &Path, replacing: &Path, limit: u64) -> io::Result<()> {
    let now = SystemTime::now();
    let mut records = Vec::new();
    let mut total = 0u64;
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        if entry.path() == replacing {
            continue;
        }
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error),
        };
        if !metadata.is_file() {
            continue;
        }
        let modified = metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        if valid_key(name) {
            let len = metadata.len();
            total = total.saturating_add(len);
            records.push((modified, entry.path(), len));
        } else if name.starts_with('.')
            && name.ends_with(".tmp")
            && now
                .duration_since(modified)
                .is_ok_and(|age| age > Duration::from_secs(3600))
        {
            let _ = remove(&entry.path());
        }
    }
    if total > limit {
        records.sort_unstable();
        for (_, path, len) in records {
            remove(&path)?;
            total = total.saturating_sub(len);
            if total <= limit {
                break;
            }
        }
    }
    Ok(())
}

fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}
