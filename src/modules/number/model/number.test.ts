import { describe, expect, it } from "vitest";
import { asChar, asSize, fixedWidth, groupBits, grouped, inBases, parseNumber, smallestWidth } from "./number";

const value = (text: string, base?: Parameters<typeof parseNumber>[1]) => {
  const r = parseNumber(text, base);
  if (!r?.ok) throw new Error(r ? r.error : "blank");
  return r;
};

describe("parseNumber", () => {
  it.each([
    ["255", 255n, 10],
    ["1,234,567", 1234567n, 10],
    ["1_000_000", 1000000n, 10],
    ["0xff", 255n, 16],
    ["0XFF", 255n, 16],
    ["ff", 255n, 16],
    ["DEADBEEF", 3735928559n, 16],
    ["0b1111_0000", 240n, 2],
    ["0o377", 255n, 8],
    ["-42", -42n, 10],
    ["-0x80", -128n, 16],
    ["1b", 27n, 16],
  ])("%s", (text, n, base) => {
    expect(value(text)).toMatchObject({ value: n, base, unit: null });
  });

  it("reads in the chosen base", () => {
    expect(value("1010", 2).value).toBe(10n);
    expect(value("10", 16).value).toBe(16n);
    expect(value("777", 8).value).toBe(511n);
    expect(parseNumber("12", 2)).toMatchObject({ ok: false, error: "Not a binary number." });
    expect(parseNumber("0xff", 2)).toMatchObject({ ok: false, error: expect.stringContaining("hex prefix") });
  });

  it("reads sizes as bytes", () => {
    expect(value("1.5 GiB")).toMatchObject({ value: 1610612736n, unit: "GiB" });
    expect(value("512MB").value).toBe(536870912n);
    expect(value("300 bytes").value).toBe(300n);
    // A lone B is bytes only with a space: 512b is a hex number.
    expect(value("512 B")).toMatchObject({ value: 512n, unit: "B" });
    expect(value("512b")).toMatchObject({ value: 0x512bn, base: 16 });
  });

  it("groups decimal digits for reading", () => {
    expect(grouped("1610612736")).toBe("1,610,612,736");
    expect(grouped("-32768")).toBe("-32,768");
    expect(grouped("7")).toBe("7");
  });

  it("keeps every digit of huge numbers", () => {
    expect(value("123456789012345678901234567890").value).toBe(123456789012345678901234567890n);
  });

  it("says what's wrong", () => {
    expect(parseNumber(" ")).toBeNull();
    expect(parseNumber("1.5")).toMatchObject({ ok: false, error: expect.stringContaining("Whole numbers") });
    expect(parseNumber("12xyz")).toMatchObject({ ok: false });
  });
});

describe("output", () => {
  it("writes every base", () => {
    expect(inBases(255n)).toEqual({ decimal: "255", hex: "0xFF", binary: "0b1111_1111", octal: "0o377" });
    expect(inBases(-10n)).toEqual({ decimal: "-10", hex: "-0xA", binary: "-0b1010", octal: "-0o12" });
    expect(groupBits("101")).toBe("0101");
  });

  it("writes fixed-width integers, two's complement for negatives", () => {
    expect(fixedWidth(-1n, 8)).toEqual({ bits: 8, unsigned: "255", signed: "-1", hex: "0xFF", binary: "0b1111_1111" });
    expect(fixedWidth(200n, 8)).toMatchObject({ unsigned: "200", signed: "-56" });
    expect(fixedWidth(256n, 8)).toBeNull();
    expect(fixedWidth(-129n, 8)).toBeNull();
    expect(fixedWidth(0xdeadbeefn, 32)).toMatchObject({ signed: "-559038737", hex: "0xDEADBEEF" });
    expect(smallestWidth(255n)).toBe(8);
    expect(smallestWidth(-129n)).toBe(16);
    expect(smallestWidth(1n << 64n)).toBeNull();
  });

  it("reads a number as a size", () => {
    expect(asSize(1536n)).toEqual({ iec: "1.5 KiB", si: "1.54 kB" });
    expect(asSize(1n)).toEqual({ iec: "1 byte", si: "1 byte" });
    expect(asSize(1610612736n)).toEqual({ iec: "1.5 GiB", si: "1.61 GB" });
    expect(asSize(-1n)).toBeNull();
  });

  it("shows the character for printable code points", () => {
    expect(asChar(65n)).toBe("A · U+0041");
    expect(asChar(0x1f600n)).toBe("😀 · U+1F600");
    expect(asChar(10n)).toBeNull();
    expect(asChar(0xd800n)).toBeNull();
  });
});
