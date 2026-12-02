//! Text encode / decode tool: Base64, hex, URL, HTML entities, JSON string, Base32, binary.

mod error;
mod service;
mod types;

pub use error::CodecError;
pub use types::{CodecRequest, CodecResponse};

#[tauri::command]
pub async fn codec_run(request: CodecRequest) -> Result<CodecResponse, CodecError> {
    service::run(&request)
}
