use tauri::{plugin::TauriPlugin, AppHandle, Manager, Wry};

const MAIN_WINDOW: &str = "main";

fn show_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let _ = window.unminimize();
    let _ = window.set_focus();
}

// Sous Windows et Linux, ouvrir un lien tickleaf:// lance une seconde instance :
// elle passe le lien à la première, puis s'arrête.
pub fn single_instance() -> TauriPlugin<Wry> {
    tauri_plugin_single_instance::init(|app, _args, _cwd| show_main_window(app))
}

// Les paquets installés déclarent tickleaf:// eux-mêmes ; une AppImage ne s'installe pas.
pub fn register_appimage(app: &AppHandle) {
    #[cfg(target_os = "linux")]
    if app.env().appimage.is_some() {
        use tauri_plugin_deep_link::DeepLinkExt;
        if let Err(error) = app.deep_link().register_all() {
            eprintln!("Enregistrement de tickleaf:// impossible : {error}");
        }
    }
    #[cfg(not(target_os = "linux"))]
    let _ = app;
}
