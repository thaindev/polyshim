mod common;
mod measure;
mod modules;
mod quit;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    measure::mark_run_start();
    tauri::Builder::default()
        // Opens the window where and how big it was left; saved on quitting (see quit.rs).
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(quit::WINDOW_STATE).build())
        .menu(quit::menu)
        .on_menu_event(|app, event| quit::on_menu(app, event.id().as_ref()))
        .setup(|app| {
            measure::mark_setup_done();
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
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(quit::on_run);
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
