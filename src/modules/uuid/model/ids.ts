// UUID (RFC 9562) and ULID generation and inspection. Pure apart from the
// injected random source and clock, so tests are deterministic.

export type IdKind = "uuid4" | "uuid7" | "ulid";

export interface GenerateOptions {
  kind: IdKind;
  count: number;
  uppercase: boolean;
  /** UUIDs only: 8-4-4-4-12 grouping. */
  hyphens: boolean;
}

export const MAX_COUNT = 1000;

type Bytes = Uint8Array<ArrayBuffer>;
type Random = (bytes: Bytes) => Bytes;
const cryptoRandom: Random = (bytes) => crypto.getRandomValues(bytes);

/**
 * `count` ids. v7 UUIDs and ULIDs made within the same millisecond stay in
 * order: the random part is incremented instead of redrawn (RFC 9562 §6.2,
 * ULID "monotonicity").
 */
export function generate(o: GenerateOptions, nowMs = Date.now(), random: Random = cryptoRandom): string[] {
  const count = Math.min(Math.max(1, Math.floor(o.count) || 1), MAX_COUNT);
  const ids: Bytes[] = [];
  for (let i = 0; i < count; i++) {
    if (o.kind === "uuid4") ids.push(uuid4(random));
    else ids.push(timeOrdered(o.kind, nowMs, ids[i - 1], random));
  }
  return ids.map((bytes) => {
    const text = o.kind === "ulid" ? toUlid(bytes) : toUuid(bytes, o.hyphens);
    return o.uppercase || o.kind === "ulid" ? text.toUpperCase() : text;
  });
}

/**
 * Re-formats an id from `generate` with `uppercase: false, hyphens: true`, so
 * changing the format keeps the same ids. ULIDs are always uppercase.
 */
export function formatId(id: string, o: Pick<GenerateOptions, "kind" | "uppercase" | "hyphens">): string {
  if (o.kind === "ulid") return id;
  const text = o.hyphens ? id : id.replaceAll("-", "");
  return o.uppercase ? text.toUpperCase() : text;
}

function uuid4(random: Random): Bytes {
  const b = random(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return b;
}

/** 48-bit ms timestamp, then random bits; within one ms, previous + 1. */
function timeOrdered(kind: "uuid7" | "ulid", nowMs: number, previous: Bytes | undefined, random: Random): Bytes {
  let b: Bytes;
  if (previous && timestampOf(previous) >= nowMs) {
    b = previous.slice();
    increment(b, kind);
  } else {
    b = random(new Uint8Array(16));
    writeTimestamp(b, nowMs);
  }
  if (kind === "uuid7") {
    b[6] = (b[6] & 0x0f) | 0x70;
    b[8] = (b[8] & 0x3f) | 0x80;
  }
  return b;
}

function writeTimestamp(b: Uint8Array, ms: number) {
  for (let i = 5; i >= 0; i--) {
    b[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
}

function timestampOf(b: Uint8Array): number {
  let ms = 0;
  for (let i = 0; i < 6; i++) ms = ms * 256 + b[i];
  return ms;
}

/** Adds one to the random part, skipping v7's version and variant bits; carries into the timestamp. */
function increment(b: Uint8Array, kind: "uuid7" | "ulid") {
  for (let i = 15; i >= 0; i--) {
    if (kind === "uuid7" && i === 6) {
      // Low nibble of byte 6 belongs to rand_a; the high nibble is the version.
      const low = (b[6] & 0x0f) + 1;
      b[6] = (b[6] & 0xf0) | (low & 0x0f);
      if (low <= 0x0f) return;
      continue;
    }
    if (kind === "uuid7" && i === 8) {
      const low = (b[8] & 0x3f) + 1;
      b[8] = (b[8] & 0xc0) | (low & 0x3f);
      if (low <= 0x3f) return;
      continue;
    }
    b[i] = (b[i] + 1) & 0xff;
    if (b[i] !== 0) return;
  }
}

function toUuid(b: Uint8Array, hyphens: boolean): string {
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return hyphens ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : hex;
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 128 bits as 26 Crockford base32 characters (the first carries only 3 bits). */
function toUlid(b: Uint8Array): string {
  let n = 0n;
  for (const x of b) n = (n << 8n) | BigInt(x);
  let out = "";
  for (let i = 0; i < 26; i++) {
    out = CROCKFORD[Number(n & 31n)] + out;
    n >>= 5n;
  }
  return out;
}

// ---- Inspect -----------------------------------------------------------------

export interface IdInfo {
  kind: "UUID" | "ULID";
  /** e.g. "7 (Unix time, random)". */
  version: string;
  variant?: string;
  /** Creation time in ms, when the id embeds one. */
  time?: number;
  /** The same 128 bits in the other notation. */
  asUuid: string;
  asUlid: string;
}

const UUID_VERSIONS: Record<number, string> = {
  1: "1 (Gregorian time, MAC)",
  2: "2 (DCE security)",
  3: "3 (MD5 of a name)",
  4: "4 (random)",
  5: "5 (SHA-1 of a name)",
  6: "6 (reordered Gregorian time)",
  7: "7 (Unix time, random)",
  8: "8 (custom)",
};

/** 100 ns intervals between 1582-10-15 (UUID epoch) and 1970-01-01. */
const GREGORIAN_OFFSET = 0x01b21dd213814000n;

/** Reads a UUID (any case, with or without hyphens, braces or urn:uuid:) or a ULID. Null if neither. */
export function inspect(text: string): IdInfo | null {
  const t = text.trim().replace(/^urn:uuid:/i, "").replace(/^\{(.*)\}$/, "$1");
  if (/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(t)) {
    return inspectUuid(t.replace(/-/g, "").toLowerCase());
  }
  if (/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i.test(t)) return inspectUlid(t.toUpperCase());
  return null;
}

function inspectUuid(hex: string): IdInfo {
  const bytes = Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16));
  const common = { kind: "UUID" as const, asUuid: toUuid(bytes, true), asUlid: toUlid(bytes) };
  if (/^0{32}$/.test(hex)) return { ...common, version: "Nil UUID" };
  if (/^f{32}$/.test(hex)) return { ...common, version: "Max UUID" };

  const version = parseInt(hex[12], 16);
  const variantBits = parseInt(hex[16], 16);
  const variant =
    variantBits < 8 ? "NCS (reserved)" : variantBits < 12 ? "RFC 9562" : variantBits < 14 ? "Microsoft (reserved)" : "Future (reserved)";
  let time: number | undefined;
  if (version === 1) time = gregorianMs(hex.slice(13, 16) + hex.slice(8, 12) + hex.slice(0, 8));
  if (version === 6) time = gregorianMs(hex.slice(0, 12) + hex.slice(13, 16));
  if (version === 7) time = parseInt(hex.slice(0, 12), 16);
  return { ...common, version: UUID_VERSIONS[version] ?? `${version} (unknown)`, variant, time };
}

function gregorianMs(hex60: string): number {
  return Number((BigInt(`0x${hex60}`) - GREGORIAN_OFFSET) / 10000n);
}

function inspectUlid(ulid: string): IdInfo {
  let n = 0n;
  for (const c of ulid) n = (n << 5n) | BigInt(CROCKFORD.indexOf(c));
  const bytes = new Uint8Array(16);
  for (let i = 15; i >= 0; i--) {
    bytes[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return {
    kind: "ULID",
    version: "ULID (Unix time, random)",
    time: timestampOf(bytes),
    asUuid: toUuid(bytes, true),
    asUlid: ulid,
  };
}
