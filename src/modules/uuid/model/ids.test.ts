import { describe, expect, it } from "vitest";
import { formatId, generate, inspect } from "./ids";

const T = Date.UTC(2026, 11, 1, 3, 36, 20, 123);
/** Fills with a fixed byte so output is predictable. */
const fill = (byte: number) => (b: Uint8Array<ArrayBuffer>) => b.fill(byte);

describe("generate", () => {
  it("makes v4 UUIDs with version and variant bits", () => {
    const [id] = generate({ kind: "uuid4", count: 1, uppercase: false, hyphens: true }, T, fill(0xff));
    expect(id).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
    expect(inspect(id)?.version).toBe("4 (random)");
  });

  it("makes v7 UUIDs that embed the time and stay ordered within a millisecond", () => {
    const ids = generate({ kind: "uuid7", count: 3, uppercase: false, hyphens: true }, T, fill(0));
    expect(ids).toEqual([
      "01a22fac-bf9b-7000-8000-000000000000",
      "01a22fac-bf9b-7000-8000-000000000001",
      "01a22fac-bf9b-7000-8000-000000000002",
    ]);
    expect(inspect(ids[0])).toMatchObject({ version: "7 (Unix time, random)", variant: "RFC 9562", time: T });
  });

  it("carries across the v7 variant bits when incrementing", () => {
    const ids = generate({ kind: "uuid7", count: 2, uppercase: false, hyphens: false }, T, fill(0xff));
    expect(ids[0].slice(12)).toBe("7fffbfffffffffffffff");
    expect(ids[1].slice(12)).toBe("7000800000000000000".padEnd(20, "0"));
    expect(inspect(ids[1])?.time).toBe(T + 1);
  });

  it("makes ordered ULIDs", () => {
    const ids = generate({ kind: "ulid", count: 2, uppercase: false, hyphens: true }, T, fill(0));
    expect(ids).toEqual(["01M8QTSFWV0000000000000000", "01M8QTSFWV0000000000000001"]);
    expect(inspect(ids[1])).toMatchObject({ kind: "ULID", time: T });
  });

  it("formats and clamps", () => {
    const [canonical] = generate({ kind: "uuid4", count: 1, uppercase: false, hyphens: true }, T, fill(0xab));
    expect(formatId(canonical, { kind: "uuid4", uppercase: true, hyphens: false })).toBe(
      generate({ kind: "uuid4", count: 1, uppercase: true, hyphens: false }, T, fill(0xab))[0],
    );
    const [plain] = generate({ kind: "uuid4", count: 1, uppercase: true, hyphens: false }, T, fill(0xab));
    expect(plain).toMatch(/^[0-9A-F]{32}$/);
    expect(generate({ kind: "uuid4", count: 5000, uppercase: false, hyphens: true })).toHaveLength(1000);
    expect(generate({ kind: "uuid4", count: 0, uppercase: false, hyphens: true })).toHaveLength(1);
    const many = generate({ kind: "uuid4", count: 100, uppercase: false, hyphens: true });
    expect(new Set(many).size).toBe(100);
  });
});

describe("inspect", () => {
  it("reads v1 and v6 Gregorian times", () => {
    // RFC 9562 Appendix A test vectors: both encode 2022-02-22T19:22:22Z.
    const expected = Date.UTC(2022, 1, 22, 19, 22, 22);
    expect(inspect("C232AB00-9414-11EC-B3C8-9F6BDECED846")).toMatchObject({ version: "1 (Gregorian time, MAC)", time: expected });
    expect(inspect("1EC9414C-232A-6B00-B3C8-9F6BDECED846")).toMatchObject({ version: "6 (reordered Gregorian time)", time: expected });
  });

  it("accepts braces, urn and missing hyphens, and converts between notations", () => {
    const info = inspect("urn:uuid:01A22FACBF9B70008000000000000000");
    expect(info).toMatchObject({ asUuid: "01a22fac-bf9b-7000-8000-000000000000", asUlid: "01M8QTSFWVE008000000000000" });
    expect(inspect("{01a22fac-bf9b-7000-8000-000000000000}")?.kind).toBe("UUID");
    expect(inspect("01m8qtsfwv0000000000000000")?.asUuid).toBe("01a22fac-bf9b-0000-0000-000000000000");
  });

  it("knows nil, max, other versions and garbage", () => {
    expect(inspect("00000000-0000-0000-0000-000000000000")?.version).toBe("Nil UUID");
    expect(inspect("FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF")?.version).toBe("Max UUID");
    expect(inspect("6ba7b810-9dad-31d1-80b4-00c04fd430c8")).toMatchObject({ version: "3 (MD5 of a name)", time: undefined });
    expect(inspect("not-an-id")).toBeNull();
    expect(inspect("81KQC8V9EV0000000000000000")).toBeNull(); // ULIDs top out at 7ZZZ…
  });
});
