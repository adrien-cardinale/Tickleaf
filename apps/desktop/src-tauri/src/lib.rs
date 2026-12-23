#[cfg(desktop)]
mod close_guard;
#[cfg(desktop)]
mod mcp_bridge;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init());

    #[cfg(mobile)]
    let builder = builder
        .plugin(tauri_plugin_barcode_scanner::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_geolocation::init())
        .plugin(tauri_plugin_geofence::init());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(close_guard::CloseGuard::default())
        .manage(mcp_bridge::McpBridge::default())
        .on_window_event(close_guard::on_window_event)
        .invoke_handler(tauri::generate_handler![
            close_guard::confirm_close,
            mcp_bridge::mcp_start,
            mcp_bridge::mcp_stop,
            mcp_bridge::mcp_respond
        ]);

    builder
        .build(tauri::generate_context!())
        .expect("erreur au lancement de Tickleaf")
        .run(|_app, _event| {
            #[cfg(target_os = "android")]
            if matches!(_event, tauri::RunEvent::Exit) {
                exit_at_once();
            }
        });
}

/// Une fois l'app fermée, Tauri appelle `exit`, qui détruit les verrous des bibliothèques d'Android pendant que ses
/// fils de dessin s'en servent encore : Android compte parfois un plantage. `_exit` ne détruit rien.
#[cfg(target_os = "android")]
fn exit_at_once() -> ! {
    extern "C" {
        fn _exit(status: std::ffi::c_int) -> !;
    }
    // SAFETY: `_exit` vient de la libc, déjà liée, et n'a pas de condition d'appel.
    unsafe { _exit(0) }
}
