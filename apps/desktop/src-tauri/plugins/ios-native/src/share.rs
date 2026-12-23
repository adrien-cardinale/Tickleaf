use std::{
    fs,
    path::{Path, PathBuf},
};

use percent_encoding::percent_decode;
use serde::{Deserialize, Serialize};
use tauri::{
    command,
    ipc::{InvokeBody, Request},
    AppHandle, Manager, Runtime,
};

use crate::{Error, IosNative, Result};

const NAME_HEADER: &str = "file-name";
const SHARE_DIR: &str = "share";

#[derive(Serialize)]
struct ShareArgs {
    path: PathBuf,
}

#[derive(Deserialize)]
struct ShareResult {
    completed: bool,
}

fn file_name(request: &Request<'_>) -> Result<String> {
    let header = request
        .headers()
        .get(NAME_HEADER)
        .ok_or(Error::InvalidName)?;
    let decoded = percent_decode(header.as_bytes())
        .decode_utf8()
        .map_err(|_| Error::InvalidName)?;
    Path::new(decoded.as_ref())
        .file_name()
        .and_then(|name| name.to_str())
        .map(str::to_owned)
        .ok_or(Error::InvalidName)
}

// The shared file is written in clear: it only lives as long as the share sheet.
#[command]
pub(crate) async fn share_file<R: Runtime>(
    app: AppHandle<R>,
    request: Request<'_>,
) -> Result<bool> {
    let InvokeBody::Raw(content) = request.body() else {
        return Err(Error::MissingContent);
    };
    let directory = std::env::temp_dir().join(SHARE_DIR);
    let path = directory.join(file_name(&request)?);
    fs::create_dir_all(&directory)?;
    fs::write(&path, content)?;

    let handle = app.state::<IosNative<R>>().0.clone();
    let result = handle
        .run_mobile_plugin_async::<ShareResult>("presentShareSheet", ShareArgs { path })
        .await;
    let _ = fs::remove_dir_all(&directory);
    Ok(result?.completed)
}
