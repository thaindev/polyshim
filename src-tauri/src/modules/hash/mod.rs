//! Hash tool: MD5, SHA-1, SHA-2 and SHA-3 digests (or HMACs) of text or a file, all at once.

mod error;
mod service;
mod types;

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{LazyLock, Mutex};

use tauri::ipc::{InvokeBody, Request};

use crate::common::encoding::Encoding;

pub use error::HashError;
pub use types::HashResponse;

/// Raw IPC: the body is the input text, options travel as headers (see `types`).
/// Runs off the async runtime because the input can be large.
#[tauri::command]
pub async fn hash_run(request: Request<'_>) -> Result<HashResponse, HashError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(HashError::Request("expected a raw body".into()));
    };
    let req = types::HashRequest::from_ipc(request.headers(), body.clone())?;
    tauri::async_runtime::spawn_blocking(move || service::run(&req))
        .await
        .map_err(|e| HashError::Request(e.to_string()))?
}

// A file is hashed piece by piece, so it is never in memory whole (a multi-GB
// download would not fit): `hash_file_start` opens a session, `hash_file_chunk`
// feeds it the next piece, `hash_file_finish` gives the digests. The frontend
// sends one piece at a time and cancels a session it no longer needs.

static SESSIONS: LazyLock<Mutex<HashMap<u32, service::Hashers>>> = LazyLock::new(Default::default);
static NEXT_SESSION: AtomicU32 = AtomicU32::new(1);
const SESSION_HEADER: &str = "x-hash-session";

#[derive(serde::Deserialize)]
pub struct HmacKey {
    text: String,
    encoding: Encoding,
}

#[tauri::command]
pub fn hash_file_start(key: Option<HmacKey>) -> Result<u32, HashError> {
    let hashers = service::Hashers::new(key.map(|k| (k.text, k.encoding)).as_ref())?;
    let id = NEXT_SESSION.fetch_add(1, Ordering::Relaxed);
    SESSIONS.lock().unwrap().insert(id, hashers);
    Ok(id)
}

/// Raw IPC: the body is the next piece of the file; the session id is a header.
#[tauri::command]
pub async fn hash_file_chunk(request: Request<'_>) -> Result<(), HashError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(HashError::Request("expected a raw body".into()));
    };
    let id: u32 = request
        .headers()
        .get(SESSION_HEADER)
        .and_then(|v| v.to_str().ok()?.parse().ok())
        .ok_or_else(|| HashError::Request("missing session".into()))?;
    // Taken out while hashing, so the lock isn't held during the work.
    let mut hashers = take(id)?;
    let body = body.clone();
    let hashers = tauri::async_runtime::spawn_blocking(move || {
        hashers.update(&body);
        hashers
    })
    .await
    .map_err(|e| HashError::Request(e.to_string()))?;
    SESSIONS.lock().unwrap().insert(id, hashers);
    Ok(())
}

#[tauri::command]
pub fn hash_file_finish(session: u32) -> Result<HashResponse, HashError> {
    Ok(take(session)?.finish())
}

#[tauri::command]
pub fn hash_file_cancel(session: u32) {
    SESSIONS.lock().unwrap().remove(&session);
}

fn take(id: u32) -> Result<service::Hashers, HashError> {
    SESSIONS.lock().unwrap().remove(&id).ok_or_else(|| HashError::Request("unknown or cancelled session".into()))
}
