#![cfg(target_os = "ios")]

use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Manager, Runtime,
};

mod error;
mod share;

pub use error::{Error, Result};

tauri::ios_plugin_binding!(init_plugin_ios_native);

pub(crate) struct IosNative<R: Runtime>(pub(crate) PluginHandle<R>);

// Commands missing from the invoke handler go straight to the Swift plugin.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ios-native")
        .invoke_handler(tauri::generate_handler![share::share_file])
        .setup(|app, api| {
            let handle = api.register_ios_plugin(init_plugin_ios_native)?;
            app.manage(IosNative(handle));
            Ok(())
        })
        .build()
}
