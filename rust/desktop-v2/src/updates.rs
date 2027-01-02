use std::process::{Command, Stdio};

#[tauri::command]
pub fn desktop_release_info(app: tauri::AppHandle) -> serde_json::Value {
    serde_json::json!({
        "version": app.package_info().version.to_string(),
        "platform": format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
    })
}

fn valid_download(url: &str) -> bool {
    url.starts_with("https://github.com/dunkean/magna-urbis/releases/download/desktop-v")
        && !url.chars().any(|c| c.is_control() || matches!(c, '"' | '\'' | '\\' | ' '))
        && [".exe", ".deb", ".AppImage"].iter().any(|extension| url.ends_with(extension))
}

/// Open only our release installers in the system browser.
#[tauri::command]
pub fn desktop_open_download(url: String) -> Result<(), String> {
    if !valid_download(&url) { return Err("Invalid desktop download URL".into()); }
    open_in_browser(&url)
}

/// An address of the web. The app's own pages are not one: on Windows they are served at http://tauri.localhost.
fn outside(url: &tauri::Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some_and(|host| host != "localhost" && !host.ends_with(".localhost") && !host.starts_with("127.") && host != "[::1]")
}

/// A link that asks for a window of its own: the web goes to the system browser, anything else opens nothing.
pub fn open_link(url: &tauri::Url) {
    if outside(url) && let Err(error) = open_in_browser(url.as_str()) {
        eprintln!("Could not open a link in the system browser: {error}");
    }
}

/// Without a shell.
fn open_in_browser(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    let mut command = {
        let mut command = Command::new("explorer.exe");
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = Command::new("open");
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = Command::new("xdg-open");
    command.arg(url).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
        .spawn().map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{outside, valid_download};

    #[test]
    fn only_the_web_opens_outside() {
        let opens = |url: &str| outside(&url.parse().unwrap());
        assert!(opens("https://github.com/dunkean/magna-urbis") && opens("http://example.com/"));
        for url in ["http://tauri.localhost/scientific/index.html", "http://localhost:5174/", "http://127.0.0.1:8791/status", "tauri://localhost/buildings.html", "file:///C:/Windows/notepad.exe", "about:blank", "javascript:alert(1)", "ms-settings:display"] {
            assert!(!opens(url), "{url}");
        }
    }

    #[test]
    fn only_release_installers_can_be_opened() {
        let base = "https://github.com/dunkean/magna-urbis/releases/download/desktop-v0.3.0/";
        for name in ["Magna%20Urbis%20V2_0.3.0_x64-setup.exe", "magna-urbis_0.3.0_amd64.deb", "magna-urbis_0.3.0_amd64.AppImage"] {
            assert!(valid_download(&format!("{base}{name}")));
        }
        for url in ["file:///tmp/setup.exe", "https://example.com/setup.exe", "https://github.com.evil.test/setup.exe",
            "https://github.com/dunkean/other/releases/download/desktop-v1/setup.exe"] {
            assert!(!valid_download(url));
        }
        for name in ["portable.zip", "setup.exe?x=1", "setup\".exe", "setup\n.exe"] {
            assert!(!valid_download(&format!("{base}{name}")));
        }
    }
}
