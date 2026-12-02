import { describe, expect, it } from "vitest";
import { convert, formatInZone, isoWithOffset, parseInput, timeZones, zoneTime, currentZoneName, preciseRelative, zoneLookup } from "./convert";

const NOW = Date.UTC(2026, 11, 1, 3, 0, 0);
const T = 1_796_096_180; // 2026-12-01T03:36:20Z

describe("parseInput", () => {
  it("detects the unit of a Unix timestamp from its length", () => {
    expect(parseInput(String(T), "auto", NOW)).toEqual({ ok: true, ms: T * 1000, source: "Unix seconds (detected from length)" });
    expect(parseInput(`${T}123`, "auto", NOW)).toMatchObject({ ms: T * 1000 + 123, source: "Unix milliseconds (detected from length)" });
    expect(parseInput(`${T}123456`, "auto", NOW)).toMatchObject({ ms: T * 1000 + 123.456 });
    expect(parseInput(`${T}123456789`, "auto", NOW)).toMatchObject({ source: "Unix nanoseconds (detected from length)" });
    expect(parseInput(`${T}.5`, "auto", NOW)).toMatchObject({ ms: T * 1000 + 500 });
    expect(parseInput("0", "auto", NOW)).toMatchObject({ ms: 0 });
    expect(parseInput("-86400", "auto", NOW)).toMatchObject({ ms: -86_400_000 });
  });

  it("honours an explicit unit", () => {
    expect(parseInput("1000", "ms", NOW)).toEqual({ ok: true, ms: 1000, source: "Unix milliseconds" });
  });

  it("reads date strings and says how they are interpreted", () => {
    expect(parseInput("2026-12-01T03:36:20Z", "auto", NOW)).toEqual({ ok: true, ms: T * 1000, source: "Date with time zone" });
    expect(parseInput("2026-12-01T10:36:20+07:00", "auto", NOW)).toMatchObject({ ms: T * 1000 });
    expect(parseInput("Tue, 01 Dec 2026 03:36:20 GMT", "auto", NOW)).toMatchObject({ ms: T * 1000, source: "Date with time zone" });
    expect(parseInput("2026-12-01", "auto", NOW)).toMatchObject({ ms: Date.UTC(2026, 11, 1), source: "Date (midnight UTC)" });
    const local = parseInput("2026-12-01 10:36:20", "auto", NOW);
    expect(local).toMatchObject({ ok: true, source: "Date in local time", ms: new Date(2026, 11, 1, 10, 36, 20).getTime() });
  });

  it("reads ISO, SQL and log date-times the way WebKit would not", () => {
    const utc = { ok: true, ms: T * 1000, source: "Date with time zone" };
    for (const text of [
      "2026-12-01 03:36:20 UTC",
      "2026-12-01 03:36:20Z",
      "2026-12-01 10:36:20 +07:00",
      "2026-12-01 10:36:20 GMT+0700",
      "2026-12-01T10:36:20+07",
      "2026-12-01T10:36:20+07:00[Asia/Ho_Chi_Minh]",
      "2026-11-30 22:36:20 -05:00",
    ]) {
      expect(parseInput(text, "auto", NOW), text).toEqual(utc);
    }
    expect(parseInput("2026-12-01 03:36:20,123 UTC", "auto", NOW)).toMatchObject({ ms: T * 1000 + 123 });
    expect(parseInput("2026-12-01 10:36:20,5", "auto", NOW)).toMatchObject({
      source: "Date in local time",
      ms: new Date(2026, 11, 1, 10, 36, 20, 500).getTime(),
    });
    expect(parseInput("2026-12-01 10:36", "auto", NOW)).toMatchObject({ ms: new Date(2026, 11, 1, 10, 36).getTime() });
    expect(parseInput("0050-01-01 00:00:00Z", "auto", NOW)).toMatchObject({ ms: -60589296000000 }); // year 50, not 1950
  });

  it("rejects dates that do not exist instead of rolling them over", () => {
    expect(parseInput("2026-02-30 10:00:00", "auto", NOW)).toMatchObject({ ok: false });
    expect(parseInput("2026-12-01 24:00:00", "auto", NOW)).toMatchObject({ ok: false });
  });

  it("knows a Date.toString() value carries its own offset", () => {
    expect(parseInput("Tue Dec 01 2026 10:36:20 GMT+0700 (Indochina Time)", "auto", NOW)).toMatchObject({
      ms: T * 1000,
      source: "Date with time zone",
    });
  });

  it("knows now, empty input, nonsense and out-of-range values", () => {
    expect(parseInput(" NOW ", "auto", NOW)).toEqual({ ok: true, ms: NOW, source: "Now" });
    expect(parseInput("  ", "auto", NOW)).toBeNull();
    expect(parseInput("yesterday-ish", "auto", NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/^Not a timestamp/) });
    expect(parseInput("9".repeat(17), "s", NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/^Out of range/) });
  });
});

describe("convert", () => {
  const value = (rows: { label: string; value: string }[], label: string) => rows.find((r) => r.label === label)?.value;

  it("formats every representation, grouped", () => {
    const c = convert(T * 1000, NOW, "Asia/Ho_Chi_Minh", "");
    expect(c.relative).toBe("in 36 minutes, 20 seconds");
    expect(c.future).toBe(true);
    expect(c.formats.map((r) => r.label)).toEqual(["ISO 8601 (UTC)", "ISO 8601 (local)", "RFC 2822 / HTTP", "SQL / logs (UTC)"]);
    expect(value(c.formats, "ISO 8601 (UTC)")).toBe("2026-12-01T03:36:20Z");
    expect(value(c.formats, "RFC 2822 / HTTP")).toBe("Tue, 01 Dec 2026 03:36:20 GMT");
    expect(value(c.formats, "SQL / logs (UTC)")).toBe("2026-12-01 03:36:20");
    expect(c.unix).toEqual([
      { label: "Seconds", value: String(T) },
      { label: "Milliseconds", value: `${T}000` },
    ]);
  });

  it("keeps sub-second precision", () => {
    const c = convert(T * 1000 + 123, NOW, "UTC", "");
    expect(value(c.formats, "ISO 8601 (UTC)")).toBe("2026-12-01T03:36:20.123Z");
    expect(value(c.formats, "SQL / logs (UTC)")).toBe("2026-12-01 03:36:20.123");
    expect(value(c.unix, "Seconds")).toBe(`${T}.123`);
  });

  it("shows local time first, then the extra zone unless it is the local one", () => {
    const c = convert(T * 1000, NOW, "Asia/Ho_Chi_Minh", "Asia/Riyadh");
    expect(c.zones.map((z) => [z.zone, z.local, z.time])).toEqual([
      ["Asia/Ho_Chi_Minh", true, "10:36:20"],
      ["Asia/Riyadh", false, "06:36:20"],
    ]);
    expect(convert(T * 1000, NOW, "UTC", "UTC").zones).toHaveLength(1);
  });

  it("reads a clock in a zone", () => {
    expect(zoneTime(T * 1000, "Asia/Riyadh", false)).toEqual({
      zone: "Asia/Riyadh",
      local: false,
      time: "06:36:20",
      date: "Tuesday, December 1, 2026",
      offset: "GMT+3",
      full: "Tue, Dec 1, 2026, 06:36:20 GMT+3",
    });
  });
});

describe("helpers", () => {
  it("prints ISO 8601 with this computer's offset, round-tripping to the same instant", () => {
    const iso = isoWithOffset(T * 1000);
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
    expect(Date.parse(iso)).toBe(T * 1000);
    expect(Date.parse(isoWithOffset(T * 1000 + 7))).toBe(T * 1000 + 7);
  });

  it("formats in a given zone with a 24-hour clock", () => {
    expect(formatInZone(T * 1000, "UTC")).toBe("Tue, Dec 1, 2026, 03:36:20 UTC");
  });

  it("lists IANA time zones", () => {
    expect(timeZones()).toContain("Asia/Tokyo");
  });
});

describe("zone names", () => {
  it("finds a zone by its old or current name, and shows the current one", () => {
    const lookup = zoneLookup(["Asia/Saigon", "Asia/Tokyo"]);
    expect(lookup.get("asia/ho chi minh")).toBe("Asia/Saigon");
    expect(lookup.get("asia/saigon")).toBe("Asia/Saigon");
    expect(lookup.get("asia/tokyo")).toBe("Asia/Tokyo");
    // A platform with the current names keeps them.
    expect(zoneLookup(["Asia/Ho_Chi_Minh"]).get("asia/saigon")).toBe("Asia/Ho_Chi_Minh");
    expect(currentZoneName("Asia/Saigon")).toBe("Asia/Ho_Chi_Minh");
    expect(currentZoneName("Asia/Tokyo")).toBe("Asia/Tokyo");
  });
});

describe("preciseRelative", () => {
  const now = 1_000_000_000_000;
  it("gives two units under a week", () => {
    expect(preciseRelative(now - (35 * 3600 + 120) * 1000, now)).toBe("1 day, 11 hours ago");
    expect(preciseRelative(now + 200 * 1000, now)).toBe("in 3 minutes, 20 seconds");
    expect(preciseRelative(now - 2 * 3600 * 1000, now)).toBe("2 hours ago");
    expect(preciseRelative(now - 5000, now)).toBe("5 seconds ago");
  });
  it("words longer spans plainly", () => {
    expect(preciseRelative(now - 30 * 86400 * 1000, now)).toBe("last month");
  });
});

describe("decimal timestamps", () => {
  it("reads seconds with a fraction (Python, logs)", () => {
    expect(parseInput("1796096180.123", "auto", 0)).toMatchObject({ ok: true, ms: 1796096180123 });
  });
});
