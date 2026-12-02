import { invoke } from "@tauri-apps/api/core";
import type { JwtRequest, JwtResponse, SignRequest, SignResponse } from "./model/types";

/** Calls the Rust `jwt_run` command. Rejects with `{ code, message }` when the token cannot be decoded. */
export function runJwt(request: JwtRequest): Promise<JwtResponse> {
  return invoke<JwtResponse>("jwt_run", { request });
}

/** Calls the Rust `jwt_sign` command. Rejects with `{ code, message }` when the JSON or key cannot be used. */
export function signJwt(request: SignRequest): Promise<SignResponse> {
  return invoke<SignResponse>("jwt_sign", { request });
}
