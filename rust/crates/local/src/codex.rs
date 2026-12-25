//! Pictures painted by the Codex command line of this computer, for a page that has no API key of its own.
//!
//! The page sends a prompt and pictures, never a word of the command: the program, its read-only sandbox and its
//! arguments are written here. Each run has an empty temporary folder, which goes with it, and only the pictures of its
//! own session are read back. Nothing of the prompt, of the pictures or of what Codex says is logged.
use super::{ApiResult, Reply, client_gone, json_reply, local_origin};
use serde_json::json;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

/// Longest time of one picture.
const PATIENCE: Duration = Duration::from_secs(300);
/// The source, its key, a neighbour and its layout.
const MOST_PICTURES: usize = 4;
const LONGEST_PROMPT: usize = 40_000;
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n";
const ORDER: &str = "Use your built-in image generation tool once to make ONE picture by EDITING the first attached image (image 1). The other attached images are references that the prompt explains, in their order. Give the tool all the attached images and exactly the prompt below, word for word. Keep the proportions of image 1. Run no shell command, read no file, do no other work, then stop.\n\nPROMPT:\n";

/// A web site open in the browser must not spend the quota of this computer: a picture is painted for the local page and
/// the desktop app alone. A request that does not say where it comes from is refused, and so is "null", which any site
/// can send from a sandboxed frame.
pub(crate) fn trusted(origin: &str) -> bool {
    !origin.is_empty() && origin != "null" && local_origin(origin)
}

/// The Codex program of the PATH.
fn program() -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) { &["codex.exe", "codex.cmd"] } else { &["codex"] };
    let path = std::env::var_os("PATH")?;
    names.iter().find_map(|name| std::env::split_paths(&path).map(|folder| folder.join(name)).find(|file| file.is_file()))
}
fn command(program: &Path) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const BELOW_NORMAL: u32 = 0x4000;
        command.creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    command
}

/// Whether Codex answers on this computer, and its version.
pub(crate) fn status() -> ApiResult<Reply> {
    static VERSION: OnceLock<String> = OnceLock::new();
    if VERSION.get().is_none()
        && let Some(program) = program()
        && let Ok(output) = command(&program).arg("--version").stdin(Stdio::null()).output()
        && output.status.success()
    {
        let _ = VERSION.set(String::from_utf8_lossy(&output.stdout).trim().chars().take(80).collect());
    }
    json_reply(json!({"found": VERSION.get().is_some(), "version": VERSION.get(), "busy": BUSY.load(Ordering::Relaxed)}))
}

/// The blocks of a request, each after its length (u32, little-endian): the prompt, then one to four PNG pictures.
fn blocks(mut body: &[u8]) -> ApiResult<(&str, Vec<&[u8]>)> {
    let mut found = Vec::new();
    while !body.is_empty() {
        let (size, rest) = body.split_at_checked(4).ok_or("Incomplete picture request.")?;
        let size = u32::from_le_bytes(size.try_into().map_err(|_| "Incomplete picture request.")?) as usize;
        let (block, rest) = rest.split_at_checked(size).ok_or("Incomplete picture request.")?;
        found.push(block);
        body = rest;
    }
    if found.len() < 2 || found.len() > MOST_PICTURES + 1 {
        return Err("A picture request holds a prompt and one to four pictures.".into());
    }
    let prompt = std::str::from_utf8(found[0]).map_err(|_| "The prompt is not UTF-8 text.")?;
    if prompt.trim().is_empty() || prompt.len() > LONGEST_PROMPT {
        return Err("The prompt is empty or too long.".into());
    }
    let pictures = found.split_off(1);
    if pictures.iter().any(|picture| !picture.starts_with(PNG)) {
        return Err("The pictures must be PNG files.".into());
    }
    Ok((prompt, pictures))
}

/// The arguments of a run: the same whatever the page sends, but for the number of pictures.
fn arguments(folder: &Path, pictures: usize) -> Vec<std::ffi::OsString> {
    let mut list: Vec<std::ffi::OsString> = ["exec", "-s", "read-only", "--skip-git-repo-check", "-c", "model_reasoning_effort=low", "-C"].map(Into::into).into();
    list.push(folder.into());
    for index in 1..=pictures {
        list.extend(["-i".into(), format!("{index}.png").into()]);
    }
    list.extend(["-o", "answer.md", "-"].map(Into::into));
    list
}

/// The identifier Codex gives its session, which names the folder of its pictures.
fn session_id(said: &str) -> Option<&str> {
    let line = said.lines().find_map(|line| line.trim().strip_prefix("session id:"))?.trim();
    (line.len() >= 8 && line.len() <= 64 && line.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')).then_some(line)
}
fn pictures_of(session: &str) -> Option<PathBuf> {
    let home = std::env::var_os("CODEX_HOME").map(PathBuf::from).or_else(|| {
        let user = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?;
        Some(PathBuf::from(user).join(".codex"))
    })?;
    Some(home.join("generated_images").join(session))
}
/// The last picture painted in a folder.
fn latest_picture(folder: &Path) -> Option<Vec<u8>> {
    let files = std::fs::read_dir(folder).ok()?.flatten().map(|entry| entry.path());
    let last = files
        .filter(|file| file.extension().is_some_and(|kind| kind.eq_ignore_ascii_case("png")))
        .max_by_key(|file| file.metadata().and_then(|meta| meta.modified()).unwrap_or(SystemTime::UNIX_EPOCH))?;
    std::fs::read(last).ok().filter(|bytes| bytes.starts_with(PNG))
}

static BUSY: AtomicBool = AtomicBool::new(false);
/// One picture at a time.
struct Turn;
impl Turn {
    fn take() -> ApiResult<Self> {
        if BUSY.swap(true, Ordering::AcqRel) { Err("Codex is already painting a picture.".into()) } else { Ok(Self) }
    }
}
impl Drop for Turn {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::Release);
    }
}
struct Folder(PathBuf);
impl Folder {
    fn new() -> std::io::Result<Self> {
        static COUNT: AtomicU64 = AtomicU64::new(0);
        let since = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |time| time.as_nanos());
        let path = std::env::temp_dir().join(format!("magna-urbis-codex-{}-{since}-{}", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed)));
        std::fs::create_dir(&path)?;
        Ok(Self(path))
    }
}
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
/// The process of this run, ended with those it started whenever the run is left, and no other.
struct Run(Child);
impl Drop for Run {
    fn drop(&mut self) {
        if matches!(self.0.try_wait(), Ok(Some(_))) {
            return;
        }
        #[cfg(windows)]
        let _ = command(Path::new("taskkill")).args(["/PID", &self.0.id().to_string(), "/T", "/F"]).stdout(Stdio::null()).stderr(Stdio::null()).status();
        #[cfg(unix)]
        let _ = Command::new("kill").args(["-9", "--", &format!("-{}", self.0.id())]).status();
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
/// Keeps what a stream says while the process runs, so that it never waits on a full pipe.
fn listen(stream: impl Read + Send + 'static, said: Arc<Mutex<Vec<u8>>>) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut stream = stream;
        let mut part = [0; 4096];
        while let Ok(count @ 1..) = stream.read(&mut part) {
            if let Ok(mut said) = said.lock()
                && said.len() < 1 << 20
            {
                said.extend_from_slice(&part[..count]);
            }
        }
    })
}

/// Paints one picture. The run ends with the request: a page that gives up closes its connection.
pub(crate) fn paint(body: &[u8]) -> ApiResult<Reply> {
    let (prompt, pictures) = blocks(body)?;
    let program = program().ok_or("Codex is not installed on this computer.")?;
    let _turn = Turn::take()?;
    let folder = Folder::new().map_err(|_| "No temporary folder for Codex.")?;
    for (index, picture) in pictures.iter().enumerate() {
        std::fs::write(folder.0.join(format!("{}.png", index + 1)), picture).map_err(|_| "The pictures could not be handed to Codex.")?;
    }
    let mut run = Run(
        command(&program)
            .args(arguments(&folder.0, pictures.len()))
            .current_dir(&folder.0)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|_| "Codex did not start.")?,
    );
    let said = Arc::new(Mutex::new(Vec::new()));
    let mut listeners = Vec::new();
    listeners.extend(run.0.stdout.take().map(|stream| listen(stream, Arc::clone(&said))));
    listeners.extend(run.0.stderr.take().map(|stream| listen(stream, Arc::clone(&said))));
    if let Some(mut input) = run.0.stdin.take() {
        input.write_all(ORDER.as_bytes()).and_then(|()| input.write_all(prompt.as_bytes())).map_err(|_| "Codex did not take the prompt.")?;
    }
    let start = Instant::now();
    let ended = loop {
        if let Ok(Some(status)) = run.0.try_wait() {
            break status;
        }
        if client_gone() {
            return Err("[client_gone] The page gave up this picture.".into());
        }
        if start.elapsed() > PATIENCE {
            return Err("Codex took more than five minutes.".into());
        }
        std::thread::sleep(Duration::from_millis(250));
    };
    // The last words come right after the end; a helper Codex left behind may hold the streams open.
    for _ in 0..20 {
        if listeners.iter().all(std::thread::JoinHandle::is_finished) {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let said = said.lock().map(|said| String::from_utf8_lossy(&said).into_owned()).unwrap_or_default();
    let painted = session_id(&said).and_then(pictures_of).and_then(|folder| latest_picture(&folder));
    painted.map(|body| Reply { kind: "image/png", body }).ok_or_else(|| {
        if ended.success() {
            "Codex ended without a picture.".into()
        } else {
            "Codex refused or failed. Check that it is signed in and that its quota is not used up.".into()
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_is_painted_for_the_local_page_and_the_desktop_app_alone() {
        for origin in ["http://127.0.0.1:5180", "http://localhost:4173", "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"] {
            assert!(trusted(origin), "{origin}");
        }
        for origin in ["", "null", "https://magna-urbis.org", "https://example.com", "http://127.0.0.1.example.com", "http://localhost.example.com", "https://tauri.localhost.example.com", "file://"] {
            assert!(!trusted(origin), "{origin}");
        }
    }

    #[test]
    fn nothing_of_the_request_reaches_the_command() {
        let folder = Path::new("own");
        let told = arguments(folder, 2);
        assert_eq!(told, ["exec", "-s", "read-only", "--skip-git-repo-check", "-c", "model_reasoning_effort=low", "-C", "own", "-i", "1.png", "-i", "2.png", "-o", "answer.md", "-"]);
        assert_eq!(session_id("x\nsession id: 019a-0b4f-77\n"), Some("019a-0b4f-77"));
        assert_eq!(session_id("session id: ../../auth"), None);
    }

    #[test]
    fn a_request_is_a_prompt_and_png_pictures() {
        let block = |bytes: &[u8]| [&(bytes.len() as u32).to_le_bytes()[..], bytes].concat();
        let good = [block(b"Paint"), block(PNG), block(PNG)].concat();
        let (prompt, pictures) = blocks(&good).unwrap();
        assert_eq!((prompt, pictures.len()), ("Paint", 2));
        assert!(blocks(&good[..good.len() - 1]).is_err());
        assert!(blocks(&block(b"Paint")).is_err());
        assert!(blocks(&[block(b"Paint"), block(b"GIF89a")].concat()).is_err());
        assert!(blocks(&[block(b" "), block(PNG)].concat()).is_err());
    }
}
