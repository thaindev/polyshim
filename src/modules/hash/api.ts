import { invoke } from "@tauri-apps/api/core";
import type { HashRequest, HashResponse } from "./model/types";

/** A file is read and sent this much at a time, so it is never in memory whole. */
export const FILE_CHUNK_BYTES = 8 * 1024 * 1024;

/**
 * Calls Rust: text goes whole to `hash_run` (raw body, options as headers); a file goes
 * piece by piece through a session (see src-tauri/src/modules/hash/mod.rs), reporting
 * `onProgress` (0–1) and stopping early once `cancelFileHash` is called.
 */
export function runHash(request: HashRequest, onProgress?: (done: number) => void): Promise<HashResponse> {
  if (request.source === "file") return hashFile(request, onProgress);
  const headers: Record<string, string> = { "x-hash-input-encoding": request.encoding };
  if (request.key) {
    // Headers are ASCII: send the key text as base64 of its UTF-8.
    headers["x-hash-key"] = bytesToBase64(new TextEncoder().encode(request.key.text));
    headers["x-hash-key-encoding"] = request.key.encoding;
  }
  return invoke<HashResponse>("hash_run", new TextEncoder().encode(request.text), { headers });
}

/** Bumped to stop the file being hashed (another file, a new key, leaving the tool). */
let generation = 0;

/** Stops the file hash in progress, if any; it rejects with code "cancelled". */
export function cancelFileHash(): void {
  generation++;
}

async function hashFile(request: Extract<HashRequest, { source: "file" }>, onProgress?: (done: number) => void): Promise<HashResponse> {
  const mine = ++generation;
  const session = await invoke<number>("hash_file_start", { key: request.key });
  const { file } = request;
  try {
    for (let at = 0; at < file.size; at += FILE_CHUNK_BYTES) {
      if (mine !== generation) throw { code: "cancelled", message: "Cancelled" };
      onProgress?.(at / file.size);
      const piece = new Uint8Array(await file.slice(at, at + FILE_CHUNK_BYTES).arrayBuffer());
      await invoke("hash_file_chunk", piece, { headers: { "x-hash-session": String(session) } });
    }
    onProgress?.(1);
    return await invoke<HashResponse>("hash_file_finish", { session });
  } catch (e) {
    void invoke("hash_file_cancel", { session });
    throw e;
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
