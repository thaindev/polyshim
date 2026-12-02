import { invoke } from "@tauri-apps/api/core";
import type { CodecRequest, CodecResponse } from "./model/types";

/** Calls the Rust `codec_run` command. Rejects with `{ code, message }`. */
export function runCodec(request: CodecRequest): Promise<CodecResponse> {
  return invoke<CodecResponse>("codec_run", { request });
}
