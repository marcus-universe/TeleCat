mod firewall;
#[cfg(target_os = "linux")]
mod gtk_log;
mod sync_server;
mod updater;

#[cfg(windows)]
use tauri::Manager;
#[cfg(desktop)]
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
};

/// WebView2 has no permission prompt UI inside Tauri, so `navigator.requestMIDIAccess()`
/// would hang forever. Grant Web MIDI (used for MIDI controller bindings) and nothing else;
/// every other permission request keeps WebView2's default behaviour.
#[cfg(windows)]
fn allow_web_midi(window: &tauri::WebviewWindow) {
    let _ = window.with_webview(|webview| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use webview2_com::PermissionRequestedEventHandler;

        let core = match webview.controller().CoreWebView2() {
            Ok(core) => core,
            Err(e) => {
                eprintln!("[telecat] MIDI permission hook: no CoreWebView2 ({e})");
                return;
            }
        };
        let handler = PermissionRequestedEventHandler::create(Box::new(|_sender, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            args.PermissionKind(&mut kind)?;
            // Plain Web MIDI is reported under the SysEx kind; all other kinds stay default.
            if kind == COREWEBVIEW2_PERMISSION_KIND_MIDI_SYSTEM_EXCLUSIVE_MESSAGES {
                args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
            }
            Ok(())
        }));
        let mut token = 0i64;
        if let Err(e) = core.add_PermissionRequested(&handler, &mut token) {
            eprintln!("[telecat] MIDI permission hook failed: {e}");
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    gtk_log::install();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(sync_server::EmbeddedServer::default())
        .invoke_handler(tauri::generate_handler![
            firewall::firewall_check,
            firewall::firewall_open,
            sync_server::server_info,
            sync_server::server_set_shared,
            sync_server::server_configure,
            sync_server::discover_servers,
            sync_server::used_local_ids,
            sync_server::osc_status,
            sync_server::osc_configure,
            updater::update_mode,
            updater::update_check,
            updater::update_install
        ])
        .setup(|app| {
            // Self-update for desktop builds (signed packages from the GitHub release)
            #[cfg(desktop)]
            app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;

            // Local sync server: projects of this computer, optionally shared in the LAN
            sync_server::start(app.handle());

            // Tray icon and menu exist on desktop only (Android has neither)
            #[cfg(desktop)]
            {
                let quit_i = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&quit_i])?;

                let mut tray = TrayIconBuilder::new().menu(&menu).show_menu_on_left_click(true).on_menu_event(
                    |app, event| {
                        if event.id.as_ref() == "quit" {
                            sync_server::flush_blocking(app);
                            app.exit(0);
                        }
                    },
                );
                if let Some(icon) = app.default_window_icon() {
                    tray = tray.icon(icon.clone());
                }
                tray.build(app)?;
            }

            #[cfg(windows)]
            if let Some(main) = app.get_webview_window("main") {
                allow_web_midi(&main);
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                sync_server::flush_blocking(app);
            }
        });
}
