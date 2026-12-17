//! In-app updates. Desktop builds that can replace themselves (Windows installer, macOS app,
//! Linux AppImage) use the Tauri updater: signed packages from the GitHub release. Everything
//! else (deb/rpm, Android, iOS) only gets told where to download; the UI handles that.

use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    current_version: String,
    notes: Option<String>,
}

/// "auto": this build can download and install updates itself. "manual": download only.
#[tauri::command]
pub fn update_mode() -> &'static str {
    #[cfg(desktop)]
    {
        // deb/rpm installs belong to the package manager; only the AppImage can replace itself
        if cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_none() {
            return "manual";
        }
        "auto"
    }
    #[cfg(mobile)]
    "manual"
}

#[cfg(desktop)]
mod desktop {
    use super::UpdateInfo;
    use crate::sync_server::EmbeddedServer;
    use serde::Serialize;
    use tauri::{AppHandle, Emitter, Manager};
    use tauri_plugin_updater::UpdaterExt;

    #[derive(Clone, Serialize)]
    struct Progress {
        downloaded: u64,
        total: Option<u64>,
    }

    pub async fn check(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
        let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
        Ok(update.map(|u| UpdateInfo { version: u.version.clone(), current_version: u.current_version.clone(), notes: u.body.clone() }))
    }

    pub async fn install(app: &AppHandle) -> Result<(), String> {
        let update = app
            .updater()
            .map_err(|e| e.to_string())?
            .check()
            .await
            .map_err(|e| e.to_string())?
            .ok_or("no update available")?;

        let mut downloaded = 0u64;
        let progress_app = app.clone();
        let bytes = update
            .download(
                move |chunk, total| {
                    downloaded += chunk as u64;
                    let _ = progress_app.emit("update-progress", Progress { downloaded, total });
                },
                || {},
            )
            .await
            .map_err(|e| e.to_string())?;

        // Persist open documents first: on Windows the installer ends this process
        app.state::<EmbeddedServer>().flush().await;
        update.install(bytes).map_err(|e| e.to_string())?;
        app.restart();
    }
}

/// Looks for a newer signed release. `None` means this version is current.
#[tauri::command]
pub async fn update_check(app: tauri::AppHandle) -> Result<Option<UpdateInfo>, String> {
    #[cfg(desktop)]
    {
        desktop::check(&app).await
    }
    #[cfg(mobile)]
    {
        let _ = app;
        Err("not supported on this platform".into())
    }
}

/// Downloads and installs the update, then restarts. Progress arrives as "update-progress" events.
#[tauri::command]
pub async fn update_install(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    {
        desktop::install(&app).await
    }
    #[cfg(mobile)]
    {
        let _ = app;
        Err("not supported on this platform".into())
    }
}
