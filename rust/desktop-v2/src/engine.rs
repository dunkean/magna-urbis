//! The native engine this window owns: started on one port for the whole session, restarted there when it stops,
//! with its messages kept in a log file so a failure can be explained in Settings and reported.
use serde_json::{Value, json};
use std::fs::{self, File};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::Manager;

/// Automatic restarts stop after this many exits within `CRASH_WINDOW`; Settings can still start the engine again.
const MAX_CRASHES: usize = 3;
const CRASH_WINDOW: Duration = Duration::from_secs(300);

#[derive(Default)]
struct State {
    child: Option<Child>,
    starting: bool,
    /// The window is closing: nothing may start any more.
    closed: bool,
    crashes: Vec<Instant>,
    /// Why the engine last stopped or could not start.
    failure: Option<String>,
}

pub struct Engine {
    binary: PathBuf,
    log: PathBuf,
    pub port: u16,
    state: Mutex<State>,
}

impl Engine {
    pub fn new(binary: PathBuf, data: PathBuf) -> std::io::Result<Self> {
        let data = std::env::var_os("MAGNA_RUNTIME_DATA").map(PathBuf::from).unwrap_or(data);
        fs::create_dir_all(&data)?;
        let log = data.join("engine.log");
        let _ = fs::rename(&log, data.join("engine.previous.log"));
        // The page keeps this address: every restart must reuse it.
        let port = std::net::TcpListener::bind("127.0.0.1:0")?.local_addr()?.port();
        Ok(Self { binary, log, port, state: Mutex::default() })
    }

    /// Start the engine unless it runs. A failure is kept for Settings: the page then generates in the browser engine.
    pub fn start(&self) {
        {
            let mut state = self.state.lock().unwrap();
            if state.closed || state.starting || state.child.is_some() { return; }
            state.starting = true;
        }
        let started = self.spawn();
        let mut state = self.state.lock().unwrap();
        state.starting = false;
        match started {
            Ok(mut child) if state.closed => super::stop_child(&mut child),
            Ok(child) => state.child = Some(child),
            Err(error) => {
                eprintln!("Native engine: {error}");
                state.crashes.push(Instant::now());
                state.failure = Some(error);
            }
        }
    }

    fn spawn(&self) -> Result<Child, String> {
        let log = File::options().create(true).append(true).open(&self.log).map_err(|e| e.to_string())?;
        let mut command = Command::new(&self.binary);
        command.args(["--port", &self.port.to_string()]).env("MAGNA_LOCAL_ADDR", "127.0.0.1:0").stderr(log);
        super::ready_child(&mut command).map(|(child, _)| child)
    }

    /// Notice an engine that stopped; true when it should be started again now.
    fn stopped(&self) -> bool {
        let mut state = self.state.lock().unwrap();
        if let Some(status) = state.child.as_mut().and_then(|child| child.try_wait().ok().flatten()) {
            state.child = None;
            state.crashes.push(Instant::now());
            state.failure = Some(status.to_string());
        }
        state.crashes.retain(|at| at.elapsed() < CRASH_WINDOW);
        state.child.is_none() && !state.closed && !state.starting && state.failure.is_some() && state.crashes.len() <= MAX_CRASHES
    }

    pub fn watch(&self) {
        while !self.state.lock().unwrap().closed {
            if self.stopped() { self.start(); }
            std::thread::sleep(Duration::from_secs(1));
        }
    }

    pub fn stop(&self) {
        let Ok(mut state) = self.state.lock() else { return };
        state.closed = true;
        if let Some(mut child) = state.child.take() { super::stop_child(&mut child); }
    }

    fn report(&self) -> Value {
        self.stopped();
        let (running, starting, failure) = {
            let state = self.state.lock().unwrap();
            (state.child.is_some(), state.starting, state.failure.clone())
        };
        json!({
            "running": running, "starting": starting, "failure": failure, "port": self.port,
            // Asked from here, not from the page: tells a stopped engine from one the page is kept away from.
            "answers": super::modules::service_status(self.port).is_some(),
            "logFile": self.log, "log": super::modules::tail(&self.log),
        })
    }
}

impl Drop for Engine {
    fn drop(&mut self) { self.stop(); }
}

#[tauri::command(async)]
pub fn desktop_engine_status(app: tauri::AppHandle) -> Value { app.state::<Engine>().report() }

#[tauri::command(async)]
pub fn desktop_engine_restart(app: tauri::AppHandle) -> Value {
    let engine = app.state::<Engine>();
    {
        let mut state = engine.state.lock().unwrap();
        if let Some(mut child) = state.child.take() { super::stop_child(&mut child); }
        state.crashes.clear();
        state.failure = None;
    }
    engine.start();
    engine.report()
}
