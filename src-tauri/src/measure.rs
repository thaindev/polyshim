//! Performance measurement hooks (see `scripts/measure.mjs`).
//!
//! Rust records when `run()` starts and when Tauri setup finishes. A
//! measurement build of the frontend (`VITE_POLYSHIM_MEASURE`) adds its own
//! marks and calls `measure_report`, which prints one line to stdout and
//! quits. Normal builds never call it, so this costs nothing there.

use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};

static RUN_START: OnceLock<f64> = OnceLock::new();
static SETUP_DONE: OnceLock<f64> = OnceLock::new();

/// Wall-clock milliseconds, comparable with JS `Date.now()`.
fn now_ms() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0)
}

pub fn mark_run_start() {
    let _ = RUN_START.set(now_ms());
}

pub fn mark_setup_done() {
    let _ = SETUP_DONE.set(now_ms());
}

#[tauri::command]
pub fn measure_report(app: tauri::AppHandle, report: serde_json::Value) {
    let line = serde_json::json!({
        "runStart": RUN_START.get(),
        "setupDone": SETUP_DONE.get(),
        "frontend": report,
    });
    println!("POLYSHIM_MEASURE {line}");
    app.exit(0);
}
