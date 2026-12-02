import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FILE_CHUNK_BYTES, cancelFileHash, runHash } from "./api";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const call = vi.mocked(invoke);
const RESULT = { bytes: 0, hmac: false, digests: [] };

/** Answers the session commands; records the size of each piece sent. */
function backend(onChunk?: () => void) {
  const pieces: number[] = [];
  call.mockImplementation(async (cmd, args) => {
    if (cmd === "hash_file_start") return 7;
    if (cmd === "hash_file_chunk") {
      pieces.push((args as Uint8Array).length);
      onChunk?.();
    }
    if (cmd === "hash_file_finish") return RESULT;
  });
  return pieces;
}

describe("runHash for a file", () => {
  beforeEach(() => call.mockReset());

  it("sends the file piece by piece in one session, reporting progress", async () => {
    const pieces = backend();
    const file = new File([new Uint8Array(2 * FILE_CHUNK_BYTES + 5)], "big.bin");
    const progress: number[] = [];
    await expect(runHash({ source: "file", name: "big.bin", file, key: { text: "k", encoding: "utf8" } }, (p) => progress.push(p))).resolves.toBe(RESULT);
    expect(pieces).toEqual([FILE_CHUNK_BYTES, FILE_CHUNK_BYTES, 5]);
    expect(call).toHaveBeenCalledWith("hash_file_start", { key: { text: "k", encoding: "utf8" } });
    expect(call).toHaveBeenCalledWith("hash_file_chunk", expect.any(Uint8Array), { headers: { "x-hash-session": "7" } });
    expect(call).toHaveBeenLastCalledWith("hash_file_finish", { session: 7 });
    expect(progress.at(-1)).toBe(1);
  });

  it("stops and drops the session once cancelled", async () => {
    const pieces = backend(() => cancelFileHash());
    const file = new File([new Uint8Array(3 * FILE_CHUNK_BYTES)], "big.bin");
    await expect(runHash({ source: "file", name: "big.bin", file, key: null })).rejects.toMatchObject({ code: "cancelled" });
    expect(pieces).toHaveLength(1);
    expect(call).toHaveBeenCalledWith("hash_file_cancel", { session: 7 });
    expect(call).not.toHaveBeenCalledWith("hash_file_finish", expect.anything());
  });
});
