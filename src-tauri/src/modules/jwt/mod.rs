//! JWT tool: decodes a token and verifies its signature (HS*, RS*, PS*,
//! ES256/384, EdDSA) against a secret, PEM, JWK or JWKS; and signs edited
//! header/payload JSON into a new token.

mod error;
mod service;
mod sign;
mod types;

pub use error::JwtError;
pub use types::{JwtRequest, JwtResponse, SignRequest, SignResponse};

#[tauri::command]
pub async fn jwt_run(request: JwtRequest) -> Result<JwtResponse, JwtError> {
    service::run(&request)
}

#[tauri::command]
pub async fn jwt_sign(request: SignRequest) -> Result<SignResponse, JwtError> {
    sign::sign(&request)
}
