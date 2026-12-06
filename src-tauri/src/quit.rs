//! Quitting waits for the frontend to save what it still holds (Notes saves a
//! moment after the last key). ⌘Q, the menu's Quit and closing the window all
//! ask the frontend first (`app:before-quit`); it calls `app_quit` once saved.
//! If it doesn't answer in time the app quits anyway.
//!
//! macOS's own Quit item (`terminate:`) ends the app without an event that can
//! be held back, so the app menu's Quit is replaced by one that goes through here.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::menu::{Menu, MenuItem, MenuItemKind};
use tauri::{AppHandle, Emitter, RunEvent, Runtime, WindowEvent};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

const QUIT_ID: &str = "quit";
const WAIT: Duration = Duration::from_secs(2);

/// What is kept of the window between launches: all but whether it shows, since it
/// starts hidden and the frontend shows it once painted (`src/app/revealWindow.ts`).
pub const WINDOW_STATE: StateFlags = StateFlags::all().difference(StateFlags::VISIBLE);

static ASKED: AtomicBool = AtomicBool::new(false);
static READY: AtomicBool = AtomicBool::new(false);

/// The default menu, with an app-menu Quit that waits for the frontend.
pub fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    #[cfg(target_os = "macos")]
    if let Some(MenuItemKind::Submenu(app_menu)) = menu.items()?.first() {
        for (i, item) in app_menu.items()?.iter().enumerate() {
            if let MenuItemKind::Predefined(p) = item
                && p.text()?.starts_with("Quit")
            {
                let quit = MenuItem::with_id(app, QUIT_ID, p.text()?, true, Some("CmdOrCtrl+Q"))?;
                app_menu.remove_at(i)?;
                app_menu.insert(&quit, i)?;
                break;
            }
        }
    }
    Ok(menu)
}

pub fn on_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if id == QUIT_ID {
        ask(app);
    }
}

pub fn on_run<R: Runtime>(app: &AppHandle<R>, event: RunEvent) {
    if READY.load(Ordering::SeqCst) {
        return;
    }
    match event {
        RunEvent::ExitRequested { api, .. } => {
            api.prevent_exit();
            ask(app);
        }
        RunEvent::WindowEvent { event: WindowEvent::CloseRequested { api, .. }, .. } => {
            api.prevent_close();
            ask(app);
        }
        _ => {}
    }
}

/// Called by the frontend once it has saved.
#[tauri::command]
pub fn app_quit(app: AppHandle) {
    quit(&app);
}

fn ask<R: Runtime>(app: &AppHandle<R>) {
    if ASKED.swap(true, Ordering::SeqCst) {
        return;
    }
    if app.emit("app:before-quit", ()).is_err() {
        return quit(app);
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(WAIT);
        quit(&app);
    });
}

fn quit<R: Runtime>(app: &AppHandle<R>) {
    READY.store(true, Ordering::SeqCst);
    // Now, while the window is still there to read; the plugin saves again on exit.
    let _ = app.save_window_state(WINDOW_STATE);
    app.exit(0);
}
