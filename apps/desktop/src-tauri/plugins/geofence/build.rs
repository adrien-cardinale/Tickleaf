const COMMANDS: &[&str] = &[
    "check_permissions",
    "request_permissions",
    "sync_geofences",
    "clear_geofences",
    "check_exact_alarms",
    "open_exact_alarm_settings",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
