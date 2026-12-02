/** Error shape every Rust tool command rejects with. */
export interface ToolError {
  code: string;
  message: string;
}

/** Normalizes anything thrown by `invoke` into a `ToolError`. */
export function toToolError(e: unknown): ToolError {
  if (typeof e === "object" && e !== null && "code" in e && "message" in e) {
    return e as ToolError;
  }
  return { code: "internal", message: e instanceof Error ? e.message : String(e) };
}
