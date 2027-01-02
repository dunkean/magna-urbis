#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, mpsc};
use std::time::Duration;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
mod engine;
mod modules;
mod updates;
mod neural;
mod graphics;
#[cfg(windows)]
mod windows_webview;

const APP_TITLE: &str = "Magna Urbis V2";

/// Own only processes started by this window. Reused services outlive it.
struct Services(Mutex<Vec<Child>>);
fn stop_child(child: &mut Child) {
    // A reaped child PID may already have been reused by an unrelated process.
    if matches!(child.try_wait(), Ok(Some(_))) { return; }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill.exe").args(["/PID", &child.id().to_string(), "/T", "/F"])
            .creation_flags(0x08000000).stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
    #[cfg(unix)]
    { let _ = Command::new("kill").args(["-TERM", "--", &format!("-{}", child.id())]).stdout(Stdio::null()).stderr(Stdio::null()).status(); }
    let _ = child.kill(); let _ = child.wait();
}
impl Services {
    fn stop(&self) { if let Ok(mut children) = self.0.lock() { for child in children.iter_mut() { stop_child(child); } } }
}
impl Drop for Services {
    fn drop(&mut self) {
        if let Ok(children) = self.0.get_mut() {
            for child in children.iter_mut() {
                stop_child(child);
            }
        }
    }
}

fn hidden(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let _ = command;
}

fn ready_child(command: &mut Command) -> Result<(Child, u16), String> {
    command.stdin(Stdio::null()).stdout(Stdio::piped());
    hidden(command);
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().ok_or("Sortie du moteur absente")?;
    let (sender, receiver) = mpsc::sync_channel(1);
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Ok(value) = serde_json::from_str::<serde_json::Value>(&line)
                && value["ready"] == true
                && let Some(port) = value["port"].as_u64().and_then(|port| u16::try_from(port).ok()) {
                let _ = sender.try_send(port);
            }
        }
    });
    match receiver.recv_timeout(Duration::from_secs(30)) {
        Ok(port) => Ok((child, port)),
        Err(error) => { let _ = child.kill(); let _ = child.wait(); Err(error.to_string()) }
    }
}

// The packaged macOS app enables this hook only when launched in smoke mode.
#[cfg(all(target_os = "macos", feature = "desktop-smoke"))]
fn smoke_mode() -> bool {
    std::env::args().any(|arg| arg == "--desktop-smoke") && std::env::var_os("MAGNA_RUNTIME_DATA").is_some()
}

#[cfg(all(target_os = "macos", feature = "desktop-smoke"))]
#[tauri::command]
fn desktop_smoke_result(app: tauri::AppHandle, report: serde_json::Value) -> Result<(), String> {
    if !smoke_mode() { return Err("Desktop smoke mode is disabled".into()); }
    println!("MAGNA_DESKTOP_SMOKE {report}");
    app.exit(if report["ok"] == true { 0 } else { 1 });
    Ok(())
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(all(target_os = "macos", feature = "desktop-smoke"))]
    let builder = builder.invoke_handler(tauri::generate_handler![engine::desktop_engine_status, engine::desktop_engine_restart, modules::desktop_status, modules::desktop_configure, modules::desktop_action, updates::desktop_release_info, updates::desktop_open_download, neural::desktop_neural_status, neural::desktop_neural_download, neural::ensure_neural, graphics::desktop_graphics_environment, desktop_smoke_result]);
    #[cfg(not(all(target_os = "macos", feature = "desktop-smoke")))]
    let builder = builder.invoke_handler(tauri::generate_handler![engine::desktop_engine_status, engine::desktop_engine_restart, modules::desktop_status, modules::desktop_configure, modules::desktop_action, updates::desktop_release_info, updates::desktop_open_download, neural::desktop_neural_status, neural::desktop_neural_download, neural::ensure_neural, graphics::desktop_graphics_environment]);
    builder
    .on_window_event(|window, event| {
        #[cfg(windows)]
        if windows_webview::is_reopening(window.app_handle()) { return; }
        if matches!(event, tauri::WindowEvent::Destroyed) {
            if let Some(engine) = window.try_state::<engine::Engine>() { engine.stop(); }
            if let Some(services) = window.try_state::<Services>() { services.stop(); }
        }
    })
    .setup(|app| {
        let resources = if cfg!(debug_assertions) { PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources") }
            else { app.path().resource_dir()?.join("resources") };
        let binary = std::env::var_os("MAGNA_LOCAL_BIN").map(PathBuf::from).unwrap_or_else(||
            resources.join(if cfg!(windows) { "magna-urbis-local.exe" } else { "magna-urbis-local" }));
        let engine = engine::Engine::new(binary, app.path().app_local_data_dir()?)?;
        let port = engine.port;
        engine.start();
        app.manage(engine);
        app.manage(Services(Mutex::new(vec![])));
        let handle = app.handle().clone();
        std::thread::spawn(move || handle.state::<engine::Engine>().watch());
        // Optional modules never prevent the procedural application from opening.
        app.manage(neural::Neural::new(resources.clone(), app.path().app_local_data_dir()?));
        app.manage(modules::Modules::new(resources, app.path().app_local_data_dir()?, app.path().app_cache_dir()?));
        let handle = app.handle().clone();
        std::thread::spawn(move || handle.state::<modules::Modules>().start_existing(&handle));
        let url = format!("v2.html?profile=local&localServer=http%3A%2F%2F127.0.0.1%3A{port}");
        #[cfg(all(target_os = "macos", feature = "desktop-smoke"))]
        let url = if smoke_mode() { format!("{url}&test=1&renderer=webgl&quality=full&lang=en") } else { url };
        #[cfg(windows)]
        windows_webview::open(app.handle(), url)?;
        #[cfg(not(windows))]
        {
            let window = main_window(app.handle(), &url);
            #[cfg(all(target_os = "macos", feature = "desktop-smoke"))]
            let window = if smoke_mode() { window.incognito(true).initialization_script(include_str!("smoke_macos.js")) } else { window };
            window.build()?;
        }
        Ok(())
    }).build(tauri::generate_context!()).expect("Magna Urbis V2 n’a pas pu démarrer")
    .run(|app, event| {
        #[cfg(windows)]
        if let tauri::RunEvent::ExitRequested { code: None, ref api, .. } = event
            && windows_webview::is_reopening(app) {
            api.prevent_exit();
            return;
        }
        // Tauri can exit without dropping managed state or delivering Destroyed.
        if matches!(event, tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit) {
            if let Some(engine) = app.try_state::<engine::Engine>() { engine.stop(); }
            if let Some(services) = app.try_state::<Services>() { services.stop(); }
        }
    });
}

fn main_window<'a>(app: &'a tauri::AppHandle, url: &str) -> WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App(url.into()))
        .title(APP_TITLE).inner_size(1440.0, 960.0).min_inner_size(800.0, 600.0)
        .on_new_window(|url, _| {
            updates::open_link(&url);
            tauri::webview::NewWindowResponse::Deny
        })
}
