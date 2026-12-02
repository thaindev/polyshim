//! Symmetric encryption / decryption tool.

mod cipher;
mod error;
mod kdf;
mod service;
mod types;

pub use error::CryptoError;
pub use types::{CryptoRequest, CryptoResponse};

/// KDFs like Argon2/scrypt can take a while, so run off the async runtime.
#[tauri::command]
pub async fn encryption_run(request: CryptoRequest) -> Result<CryptoResponse, CryptoError> {
    tauri::async_runtime::spawn_blocking(move || service::run(&request))
        .await
        .map_err(|e| CryptoError::Internal(e.to_string()))?
}
