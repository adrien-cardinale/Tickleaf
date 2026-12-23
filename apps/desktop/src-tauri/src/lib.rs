#[cfg(desktop)]
mod close_guard;
#[cfg(desktop)]
mod deep_links;
#[cfg(desktop)]
mod mcp_bridge;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // Doit rester le premier plugin : un second lancement s'arrête avant d'ouvrir quoi que ce soit.
    #[cfg(desktop)]
    let builder = builder.plugin(deep_links::single_instance());

    let builder = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init());

    #[cfg(not(target_os = "ios"))]
    let builder = builder.plugin(tauri_plugin_notification::init());

    #[cfg(mobile)]
    let builder = builder
        .plugin(tauri_plugin_barcode_scanner::init())
        .plugin(tauri_plugin_geolocation::init());

    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_geofence::init());

    // iOS peut tuer la page d'une app en arrière-plan : sans rechargement, elle revient blanche.
    #[cfg(target_os = "ios")]
    let builder = builder
        .plugin(tauri_plugin_ios_native::init())
        .on_web_content_process_terminate(|webview| {
            let _ = webview.reload();
        });

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(close_guard::CloseGuard::default())
        .manage(mcp_bridge::McpBridge::default())
        .setup(|app| {
            deep_links::register_appimage(app.handle());
            Ok(())
        })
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
