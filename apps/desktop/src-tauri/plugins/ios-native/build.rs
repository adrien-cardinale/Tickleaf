const COMMANDS: &[&str] = &[
    "check_permissions",
    "request_permissions",
    "sync_reminders",
    "notify",
    "share_file",
    "tap_feedback",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).ios_path("ios").build();
}
