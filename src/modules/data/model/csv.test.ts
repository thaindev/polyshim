import { describe, expect, it } from "vitest";
import { detectDelimiter, parseCsv, splitRecords, toCsv } from "./csv";

describe("reading CSV", () => {
  it("handles quotes, escaped quotes, embedded delimiters and line breaks", () => {
    expect(splitRecords('a,b\n"x, y","say ""hi""\nthere"\r\n1,\n', ",")).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"\nthere'],
      ["1", ""],
    ]);
    expect(() => splitRecords('"open', ",")).toThrow("never closed");
  });

  it("detects the delimiter from the header line", () => {
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(detectDelimiter("a\tb\n1\t2")).toBe("\t");
    expect(detectDelimiter('"x;y",b\n')).toBe(",");
  });

  it("maps rows to objects, inferring plain numbers, booleans and null", () => {
    const csv = "id,name,active,zip,big,note\n1,Ann,true,007,12345678901234567890,null\n2.5,Bob,false,10000,1,";
    expect(parseCsv(csv, true)).toEqual([
      { id: 1, name: "Ann", active: true, zip: "007", big: "12345678901234567890", note: null },
      { id: 2.5, name: "Bob", active: false, zip: 10000, big: 1, note: "" },
    ]);
    expect(parseCsv("a\n1", false)).toEqual([{ a: "1" }]);
    expect(parseCsv("", true)).toEqual([]);
  });

  it("keeps numbers that would print differently as text", () => {
    expect(parseCsv("price,zero,long\n1.50,-0,0.1000000000000000055511\n2.5,0,1", true)).toEqual([
      { price: "1.50", zero: "-0", long: "0.1000000000000000055511" },
      { price: 2.5, zero: 0, long: 1 },
    ]);
  });

  it("never drops a field: repeated names get a suffix, extra fields a column number", () => {
    expect(parseCsv("a,a,b\n1,2,3,4", true)).toEqual([{ a: 1, a_2: 2, b: 3, _4: 4 }]);
    expect(parseCsv('note\n"a, b"\nc, d', false)).toEqual([{ note: "a, b" }, { note: "c", _2: " d" }]);
    expect(parseCsv(",x\n1,2", true)).toEqual([{ _1: 1, x: 2 }]);
    expect(parseCsv("a,b\n1,2,", true)).toEqual([{ a: 1, b: 2 }]); // trailing delimiter
  });
});

describe("writing CSV", () => {
  it("ignores the byte order mark Excel writes", () => {
    expect(parseCsv('\uFEFF"id",name\n1,Ann', true)).toEqual([{ id: 1, name: "Ann" }]);
  });

  it("flattens nested objects, unions columns and quotes when needed", () => {
    const rows = [
      { id: 1, user: { name: "Ann", city: "Hà Nội" }, tags: ["a", "b"] },
      { id: 2, note: 'say "hi", ok' },
    ];
    expect(toCsv(rows, ",")).toBe(
      'id,user.name,user.city,tags,note\n1,Ann,Hà Nội,"[""a"",""b""]",\n2,,,,"say ""hi"", ok"',
    );
    expect(toCsv({ a: null }, ";")).toBe("a\n");
  });

  it("refuses values that are not rows", () => {
    expect(() => toCsv([1, 2], ",")).toThrow("array of objects");
  });
});
