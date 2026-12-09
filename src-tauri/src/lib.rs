mod common;
mod measure;
mod modules;
mod quit;

/// The identifier a build runs under: a debug build (`pnpm tauri dev`) adds `.dev`, so its notes,
/// window state and the rest Tauri keeps by identifier are its own, apart from the installed app's.
fn identifier_for(base: &str, debug: bool) -> String {
    if debug {
        format!("{base}.dev")
    } else {
        base.to_owned()
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    measure::mark_run_start();
    let mut context = tauri::generate_context!();
    let config = context.config_mut();
    config.identifier = identifier_for(&config.identifier, cfg!(debug_assertions));
    tauri::Builder::default()
        // Links in notes open in the default browser (http, https, mailto: the capability's scope),
        // only when asked (⌘-click, Open): `init()` would add a script opening every link clicked.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        // Opens the window where and how big it was left; saved on quitting (see quit.rs).
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(quit::WINDOW_STATE).build())
        .menu(quit::menu)
        .on_menu_event(|app, event| quit::on_menu(app, event.id().as_ref()))
        .setup(|app| {
            measure::mark_setup_done();
            maximize_on_first_launch(app.handle());
            show_window_as_fallback(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            modules::encryption::encryption_run,
            modules::codec::codec_run,
            modules::hash::hash_run,
            modules::hash::hash_file_start,
            modules::hash::hash_file_chunk,
            modules::hash::hash_file_finish,
            modules::hash::hash_file_cancel,
            modules::json::json_format,
            modules::json::json_tree,
            modules::jwt::jwt_run,
            modules::jwt::jwt_sign,
            modules::notes::notes_load,
            modules::notes::notes_save,
            modules::notes::notes_set_aside,
            quit::app_quit,
            measure::measure_report,
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(quit::on_run);
}

/// With no window state saved yet (the first launch), the main window opens maximized;
/// after that the window-state plugin opens it as it was left.
fn maximize_on_first_launch(app: &tauri::AppHandle) {
    use tauri::Manager;
    let saved = app
        .path()
        .app_config_dir()
        .map(|dir| dir.join(tauri_plugin_window_state::DEFAULT_FILENAME).exists())
        .unwrap_or(true);
    if !saved && let Some(window) = app.get_webview_window("main") {
        let _ = window.maximize();
    }
}

/// The main window starts hidden and the frontend shows it once painted (see
/// `src/app/revealWindow.ts`). If that never happens (e.g. a frontend crash),
/// show it anyway so the app is never running invisibly.
fn show_window_as_fallback(app: tauri::AppHandle) {
    use tauri::Manager;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(3));
        if let Some(window) = app.get_webview_window("main")
            && !window.is_visible().unwrap_or(true)
        {
            let _ = window.show();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::identifier_for;

    #[test]
    fn a_debug_build_keeps_its_data_apart() {
        assert_eq!(identifier_for("app.polyshim", true), "app.polyshim.dev");
        assert_eq!(identifier_for("app.polyshim", false), "app.polyshim");
    }
}
