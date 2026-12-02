import { invoke } from "@tauri-apps/api/core";
import type { CryptoRequest, CryptoResponse } from "./model/types";

/** Calls the Rust `encryption_run` command. Rejects with `{ code, message }`. */
export function runEncryption(request: CryptoRequest): Promise<CryptoResponse> {
  return invoke<CryptoResponse>("encryption_run", { request });
}
