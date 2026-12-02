//! JSON beautify / minify / sort keys. Also used by other tools to pretty-print output.

mod error;
mod service;
mod tree;
mod types;

use tauri::ipc::{InvokeBody, Request, Response};

pub use error::JsonError;

/// Pretty-prints JSON text with 2-space indent, keeping key order, duplicate
/// keys and number text exactly. For other tools that show JSON.
pub fn beautify(input: &str) -> Result<String, JsonError> {
    service::run(&types::JsonRequest {
        mode: types::Mode::Beautify,
        indent: types::Indent::Two,
        sort_keys: false,
        unescape: false,
        query: String::new(),
        input: input.to_owned(),
    })
}

/// Minifies JSON text, keeping key order, duplicate keys and number text exactly.
pub fn minify(input: &str) -> Result<String, JsonError> {
    service::run(&types::JsonRequest {
        mode: types::Mode::Minify,
        indent: types::Indent::Two,
        sort_keys: false,
        unescape: false,
        query: String::new(),
        input: input.to_owned(),
    })
}

/// Raw IPC (see `types`): UTF-8 body in, UTF-8 bytes out. Runs off the async
/// runtime because inputs can be many megabytes.
#[tauri::command]
pub async fn json_format(request: Request<'_>) -> Result<Response, JsonError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(JsonError::request("expected a raw UTF-8 body"));
    };
    let req = types::JsonRequest::from_ipc(request.headers(), body).map_err(JsonError::request)?;
    let output = tauri::async_runtime::spawn_blocking(move || service::run(&req))
        .await
        .map_err(|e| JsonError::request(e.to_string()))??;
    Ok(Response::new(output.into_bytes()))
}

/// Tree view data for a JSON document (binary layout in `tree`). Raw UTF-8 body
/// in, like `json_format`; parsing runs off the UI thread and off the async runtime.
#[tauri::command]
pub async fn json_tree(request: Request<'_>) -> Result<Response, JsonError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(JsonError::request("expected a raw UTF-8 body"));
    };
    let input = String::from_utf8(body.to_vec()).map_err(|_| JsonError::request("input is not valid UTF-8"))?;
    let bytes = tauri::async_runtime::spawn_blocking(move || tree::build(&input))
        .await
        .map_err(|e| JsonError::request(e.to_string()))??;
    Ok(Response::new(bytes))
}
