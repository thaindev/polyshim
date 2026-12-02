import { describe, expect, it } from "vitest";
import { encodeOutput } from "./output";

describe("encodeOutput", () => {
  it("shows the bytes in each encoding", () => {
    const hex = "68656c6c6f3f3e"; // "hello?>"
    expect(encodeOutput(hex, "hex")).toEqual({ text: hex });
    expect(encodeOutput(hex, "utf8")).toEqual({ text: "hello?>" });
    expect(encodeOutput(hex, "base64")).toEqual({ text: "aGVsbG8/Pg==" });
    expect(encodeOutput(hex, "base64url")).toEqual({ text: "aGVsbG8_Pg" });
    expect(encodeOutput("", "base64")).toEqual({ text: "" });
  });

  it("says when the bytes aren't text", () => {
    expect(encodeOutput("ff00", "utf8")).toEqual({ error: expect.stringContaining("isn't valid UTF-8") });
  });

  it("handles large outputs", () => {
    expect((encodeOutput("00".repeat(200_000), "base64") as { text: string }).text).toHaveLength(266_668);
  });
});
