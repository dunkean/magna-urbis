#[derive(serde::Serialize)]
pub struct GraphicsEnvironment {
    app: String,
    webview: String,
    drivers: String,
}

#[tauri::command]
pub async fn desktop_graphics_environment(
    window: tauri::WebviewWindow,
) -> Option<GraphicsEnvironment> {
    #[cfg(windows)]
    {
        use tauri::Manager;
        let app = window.package_info().version.to_string();
        let (send, mut receive) = tauri::async_runtime::channel(1);
        window
            .with_webview(move |webview| {
                let mut version = Default::default();
                // WebView2 allocates the string on the COM task heap. Read the running runtime.
                let version = unsafe { webview.environment().BrowserVersionString(&mut version) }
                    .ok()
                    .map(|()| webview2_com::take_pwstr(version));
                let _ = send.try_send(version);
            })
            .ok()?;
        let webview = receive.recv().await??;
        let drivers = tauri::async_runtime::spawn_blocking(display_drivers)
            .await
            .ok()??;
        Some(GraphicsEnvironment {
            app,
            webview,
            drivers,
        })
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        None
    }
}

#[cfg(windows)]
fn display_drivers() -> Option<String> {
    use windows::Win32::Graphics::Dxgi::{
        CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, DXGI_ERROR_NOT_FOUND, IDXGIDevice,
        IDXGIFactory1,
    };
    use windows::core::Interface;

    let factory: IDXGIFactory1 = unsafe { CreateDXGIFactory1() }.ok()?;
    let mut drivers = Vec::new();
    for index in 0.. {
        let adapter = match unsafe { factory.EnumAdapters1(index) } {
            Ok(adapter) => adapter,
            Err(error) if error.code() == DXGI_ERROR_NOT_FOUND => break,
            Err(_) => return None,
        };
        let desc = unsafe { adapter.GetDesc1() }.ok()?;
        if desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 {
            continue;
        }
        // DXGI provides the installed user-mode version without creating a GPU device.
        let version = unsafe { adapter.CheckInterfaceSupport(&IDXGIDevice::IID) }.ok()?;
        drivers.push(format!(
            "{:04x}:{:04x}:{:08x}:{:02x}:{version:016x}",
            desc.VendorId, desc.DeviceId, desc.SubSysId, desc.Revision
        ));
    }
    drivers.sort_unstable();
    (!drivers.is_empty()).then(|| drivers.join(","))
}
