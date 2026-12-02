use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewWindow, webview::PageLoadEvent};
use webview2_com::{
    BrowserProcessExitedEventHandler, Microsoft::Web::WebView2::Win32::ICoreWebView2Environment5,
};
use windows::core::Interface;

const DEFAULT_BACKEND: &str = "webview2-default-backend";
// Setting additional_browser_args replaces Wry's defaults, including its autoplay policy.
const VULKAN_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --use-angle=vulkan";
const PROBE: &str = r#"
(() => {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return renderer;
})()
"#;

#[derive(Default)]
struct Reopening(AtomicBool);

pub fn is_reopening(app: &AppHandle) -> bool {
    app.try_state::<Reopening>()
        .is_some_and(|state| state.0.load(Ordering::Acquire))
}

pub fn open(app: &AppHandle, url: String) -> tauri::Result<()> {
    let profile = app.path().app_local_data_dir()?;
    let marker = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
        .filter(|value| !value.is_empty())
        .map_or_else(|| profile.clone(), PathBuf::from)
        .join(DEFAULT_BACKEND);
    if marker.is_file() {
        return crate::main_window(app, &url)
            .data_directory(profile)
            .build()
            .map(drop);
    }

    app.manage(Reopening::default());
    let (send, receive) = mpsc::sync_channel(1);
    let first_load = AtomicBool::new(true);
    let window = crate::main_window(app, &url)
        .data_directory(profile.clone())
        .additional_browser_args(VULKAN_ARGS)
        .visible(false)
        .title("")
        .on_page_load(move |window, payload| {
            if payload.event() != PageLoadEvent::Finished
                || !first_load.swap(false, Ordering::Relaxed)
            {
                return;
            }
            let send = send.clone();
            let _ = window.eval_with_callback(PROBE, move |result| {
                let _ = send.try_send(serde_json::from_str::<String>(&result).unwrap_or_default());
            });
        })
        .build();
    let window = match window {
        Ok(window) => window,
        Err(error) => {
            eprintln!("WebView2 Vulkan startup failed: {error}");
            crate::main_window(app, &url)
                .data_directory(profile)
                .build()?;
            remember_default(&marker);
            return Ok(());
        }
    };

    std::thread::spawn(move || {
        let renderer = receive
            .recv_timeout(Duration::from_secs(12))
            .unwrap_or_default();
        let renderer = renderer.to_ascii_lowercase();
        if renderer.contains("vulkan")
            && !renderer.contains("swiftshader")
            && !renderer.contains("software")
        {
            let _ = window.set_title(crate::APP_TITLE);
            let _ = window.show();
        } else if let Err(error) = reopen_default(&window, profile, url, marker) {
            eprintln!("Could not reopen WebView2 with its default backend: {error}");
            window.app_handle().exit(1);
        }
    });
    Ok(())
}

fn reopen_default(
    window: &WebviewWindow,
    profile: PathBuf,
    url: String,
    marker: PathBuf,
) -> tauri::Result<()> {
    let app = window.app_handle().clone();
    let (window_closed, window_exit) = mpsc::sync_channel(1);
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            let _ = window_closed.try_send(());
        }
    });
    let (browser_closed, browser_exit) = mpsc::sync_channel(1);
    let exit_callback = browser_closed.clone();
    app.state::<Reopening>().0.store(true, Ordering::Release);
    // WebView2 rejects different options for a profile until its browser process releases it.
    window.with_webview(move |webview| {
        if let Ok(environment) = webview.environment().cast::<ICoreWebView2Environment5>() {
            let on_exit = BrowserProcessExitedEventHandler::create(Box::new(move |_, _| {
                let _ = exit_callback.try_send(());
                Ok(())
            }));
            let _ = unsafe { environment.add_BrowserProcessExited(&on_exit, &mut 0) };
        }
        // Close the controller while its native parent still exists.
        let _ = unsafe { webview.controller().Close() };
    })?;
    window.destroy()?;
    let _ = window_exit.recv_timeout(Duration::from_secs(5));
    // Keep the channel open through the timeout even if WebView2 drops the handler.
    let _ = browser_exit.recv_timeout(Duration::from_secs(8));
    drop(browser_closed);
    crate::main_window(&app, &url)
        .data_directory(profile)
        .build()?;
    app.state::<Reopening>().0.store(false, Ordering::Release);
    remember_default(&marker);
    Ok(())
}

fn remember_default(marker: &std::path::Path) {
    if let Err(error) = std::fs::write(marker, []) {
        eprintln!("Could not save WebView2 backend preference: {error}");
    }
}
