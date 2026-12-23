use tauri::{command, AppHandle, Runtime};

use crate::{
    platform, ExactAlarmStatus, GeofenceTarget, PermissionStatus, Result, SyncRequest, SyncResponse,
};

#[command]
pub(crate) async fn check_permissions<R: Runtime>(app: AppHandle<R>) -> Result<PermissionStatus> {
    platform::run(&app, "checkPermissions", ())
}

#[command]
pub(crate) async fn request_permissions<R: Runtime>(app: AppHandle<R>) -> Result<PermissionStatus> {
    platform::run(&app, "requestPermissions", ())
}

#[command]
pub(crate) async fn sync_geofences<R: Runtime>(
    app: AppHandle<R>,
    targets: Vec<GeofenceTarget>,
) -> Result<SyncResponse> {
    platform::run(&app, "syncGeofences", SyncRequest { targets })
}

#[command]
pub(crate) async fn clear_geofences<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    platform::run(&app, "clearGeofences", ())
}

#[command]
pub(crate) async fn check_exact_alarms<R: Runtime>(app: AppHandle<R>) -> Result<ExactAlarmStatus> {
    platform::run(&app, "checkExactAlarms", ())
}

#[command]
pub(crate) async fn open_exact_alarm_settings<R: Runtime>(
    app: AppHandle<R>,
) -> Result<ExactAlarmStatus> {
    platform::run(&app, "openExactAlarmSettings", ())
}
