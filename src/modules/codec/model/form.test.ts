import { describe, expect, it } from "vitest";
import { FORMATS, formatInfo } from "./catalog";
import { type CodecForm, DEFAULT_FORM, buildRequest, hasOptions, switchDirection, effectiveFormat } from "./form";

const form = (patch: Partial<CodecForm> = {}): CodecForm => ({ ...DEFAULT_FORM, ...patch });

describe("buildRequest", () => {
  it("is null without input", () => {
    expect(buildRequest(form())).toBeNull();
  });

  it("defaults to decoding standard Base64", () => {
    expect(buildRequest(form({ input: "aGk=" }))).toEqual({
      direction: "decode",
      format: { type: "base64", urlSafe: false, padding: true },
      input: "aGk=",
    });
  });

  it.each([
    [{ format: "base64", base64UrlSafe: true, base64Padding: false }, { type: "base64", urlSafe: true, padding: false }],
    [{ format: "hex", hexUppercase: true, hexSeparator: "space" }, { type: "hex", uppercase: true, separator: "space" }],
    [{ format: "url", urlMode: "form" }, { type: "url", mode: "form" }],
    [{ format: "html", htmlMode: "nonAscii" }, { type: "html", mode: "nonAscii" }],
    [{ format: "jsonString" }, { type: "jsonString" }],
    [{ format: "base32", base32Padding: false }, { type: "base32", padding: false }],
    [{ format: "binary" }, { type: "binary" }],
  ] as const)("builds %o", (patch, expected) => {
    expect(buildRequest(form({ ...patch, input: "x" }))?.format).toEqual(expected);
  });

  it("keeps options of other formats when switching format", () => {
    const f = form({ format: "hex", hexUppercase: true, input: "x" });
    expect(buildRequest({ ...f, format: "base64" })?.format.type).toBe("base64");
    expect(buildRequest({ ...f, format: "hex" })?.format).toMatchObject({ uppercase: true });
  });
});

describe("switchDirection", () => {
  it("flips direction and feeds the output back", () => {
    expect(switchDirection(form({ input: "aGk=" }), "hi")).toMatchObject({ direction: "encode", input: "hi" });
  });

  it("keeps the input when there is no output", () => {
    expect(switchDirection(form({ direction: "encode", input: "hi" }), null)).toMatchObject({
      direction: "decode",
      input: "hi",
    });
  });
});

describe("hasOptions", () => {
  it("shows encode options except for option-less formats", () => {
    expect(hasOptions(form({ direction: "encode", format: "base64" }))).toBe(true);
    expect(hasOptions(form({ direction: "encode", format: "binary" }))).toBe(false);
  });

  it("only URL has decode options", () => {
    expect(hasOptions(form({ format: "url" }))).toBe(true);
    expect(hasOptions(form({ format: "base64" }))).toBe(false);
  });
});

describe("catalog", () => {
  it("lists Base64 first with a decode hint for every format", () => {
    expect(FORMATS[0].id).toBe("base64");
    for (const f of FORMATS) expect(formatInfo(f.id).decodeHint).not.toBe("");
  });
});

describe("auto format", () => {
  const auto = (input: string, direction: "encode" | "decode" = "decode") => ({ ...DEFAULT_FORM, direction, input });

  it("decodes in the format found, and encodes as Base64", () => {
    expect(effectiveFormat(auto("aGVsbG8="))).toBe("base64");
    expect(effectiveFormat(auto("48656c6c6f"))).toBe("hex");
    expect(effectiveFormat(auto("hello", "encode"))).toBe("base64");
    expect(buildRequest(auto("plain words"))).toBeNull();
    expect(buildRequest(auto("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig"))).toBeNull();
  });

  it("keeps the format found when swapping, so re-encoding matches", () => {
    expect(switchDirection(auto("48656c6c6f"), "Hello")).toMatchObject({ direction: "encode", format: "hex", input: "Hello" });
  });
});
