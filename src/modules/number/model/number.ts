// Whole numbers in every base, as fixed-width integers, and as byte sizes.
// BigInt throughout, so no size loses digits.

export type Base = 2 | 8 | 10 | 16;
export type BaseChoice = "auto" | Base;
export type Width = "auto" | 8 | 16 | 32 | 64;

export const BASE_NAME: Record<Base, string> = { 2: "binary", 8: "octal", 10: "decimal", 16: "hex" };

const DIGITS: Record<Base, RegExp> = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^\d+$/, 16: /^[0-9a-f]+$/ };
const PREFIX: Record<string, Base> = { "0x": 16, "0b": 2, "0o": 8 };

/** Byte units: SI (kB = 1000) and IEC (KiB = 1024). Bare KB/MB/GB as people mostly mean them: 1024. */
// No bare "b": 1b is a hex number.
const UNITS: Record<string, bigint> = {
  byte: 1n,
  bytes: 1n,
  kb: 1024n,
  mb: 1024n ** 2n,
  gb: 1024n ** 3n,
  tb: 1024n ** 4n,
  pb: 1024n ** 5n,
  kib: 1024n,
  mib: 1024n ** 2n,
  gib: 1024n ** 3n,
  tib: 1024n ** 4n,
  pib: 1024n ** 5n,
};

export type Parsed =
  | { ok: true; value: bigint; base: Base; /** "1.5 GiB" read as bytes */ unit: string | null }
  | { ok: false; error: string };

/** A number as typed; null when blank. */
export function parseNumber(input: string, choice: BaseChoice = "auto"): Parsed | null {
  const text = input.trim();
  if (!text) return null;

  // A size: 1.5 GiB, 512MB, 300 bytes; "512 B" too, but only with a space: 512b is hex.
  const size = /^(\d+(?:\.\d+)?)(\s*)([a-z]+)$/i.exec(text.replaceAll(",", ""));
  const unitName = size?.[3].toLowerCase() ?? "";
  const unit = UNITS[unitName] ?? (unitName === "b" && size?.[2] ? 1n : undefined);
  if (size && choice !== 16 && unit !== undefined) {
    const [whole, frac = ""] = size[1].split(".");
    const scale = 10n ** BigInt(frac.length);
    const exact = (BigInt(whole + frac) * unit) / scale;
    return { ok: true, value: exact, base: 10, unit: size[3] };
  }

  let body = text.toLowerCase().replace(/[\s_']/g, "");
  let negative = false;
  if (/^[+-]/.test(body)) {
    negative = body[0] === "-";
    body = body.slice(1);
  }
  let base: Base;
  const prefix = PREFIX[body.slice(0, 2)];
  if (prefix) {
    if (choice !== "auto" && choice !== prefix) return { ok: false, error: `${body.slice(0, 2)} is a ${BASE_NAME[prefix]} prefix, but ${BASE_NAME[choice]} is chosen.` };
    base = prefix;
    body = body.slice(2);
  } else if (choice !== "auto") {
    base = choice;
  } else {
    // Hex digits make it hex (ff, DEADBEEF); otherwise decimal (1,234,567 too).
    base = /[a-f]/.test(body) ? 16 : 10;
  }
  if (base === 10) body = body.replaceAll(",", "");
  if (base === 16) body = body.replace(/^#/, "");
  if (/^\d*\.\d+$/.test(body) && base === 10) return { ok: false, error: "Whole numbers only (sizes like 1.5 GB are fine)." };
  if (!body || !DIGITS[base].test(body)) return { ok: false, error: `Not a ${BASE_NAME[base]} number.` };
  if (body.length > 4096) return { ok: false, error: "That number is too long." };
  const prefixed = base === 10 ? body : `0${({ 2: "b", 8: "o", 16: "x" } as const)[base]}${body}`;
  const value = BigInt(prefixed);
  return { ok: true, value: negative ? -value : value, base, unit: null };
}

const sign = (n: bigint) => (n < 0n ? "-" : "");
const abs = (n: bigint) => (n < 0n ? -n : n);

/** Binary in groups of 4 with _, as JS, C#, Python, Rust, Go and Java all accept. */
export function groupBits(bits: string): string {
  const padded = bits.padStart(Math.ceil(bits.length / 4) * 4, "0");
  return padded.replace(/(.{4})(?=.)/g, "$1_");
}

/** 1610612736 → "1,610,612,736", for reading; values are copied without the commas. */
export function grouped(decimal: string): string {
  return BigInt(decimal).toLocaleString("en-US");
}

export interface Bases {
  decimal: string;
  hex: string;
  binary: string;
  octal: string;
}

export function inBases(n: bigint): Bases {
  const a = abs(n);
  return {
    decimal: n.toString(),
    hex: `${sign(n)}0x${a.toString(16).toUpperCase()}`,
    binary: `${sign(n)}0b${groupBits(a.toString(2))}`,
    octal: `${sign(n)}0o${a.toString(8)}`,
  };
}

export interface FixedWidth {
  bits: 8 | 16 | 32 | 64;
  unsigned: string;
  signed: string;
  hex: string;
  binary: string;
}

/** The smallest of 8/16/32/64 bits `n` fits in, signed or not; null when it fits none. */
export function smallestWidth(n: bigint): 8 | 16 | 32 | 64 | null {
  for (const bits of [8, 16, 32, 64] as const) if (fits(n, bits)) return bits;
  return null;
}

/** From the lowest signed value to the highest unsigned one. */
function fits(n: bigint, bits: number): boolean {
  const w = BigInt(bits);
  return n >= -(1n << (w - 1n)) && n < 1n << w;
}

/** `n` as a `bits`-wide integer (two's complement for negatives); null when it doesn't fit. */
export function fixedWidth(n: bigint, bits: 8 | 16 | 32 | 64): FixedWidth | null {
  if (!fits(n, bits)) return null;
  const w = BigInt(bits);
  const raw = n < 0n ? (1n << w) + n : n;
  const signed = raw >= 1n << (w - 1n) ? raw - (1n << w) : raw;
  return {
    bits,
    unsigned: raw.toString(),
    signed: signed.toString(),
    hex: `0x${raw.toString(16).toUpperCase().padStart(bits / 4, "0")}`,
    binary: `0b${groupBits(raw.toString(2).padStart(bits, "0"))}`,
  };
}

const IEC = ["bytes", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
const SI = ["bytes", "kB", "MB", "GB", "TB", "PB", "EB"];

/** `bytes` in the largest unit that keeps it ≥ 1: 1536 → "1.5 KiB". */
function size(bytes: bigint, step: bigint, units: string[]): string {
  let unit = 0;
  let div = 1n;
  while (unit < units.length - 1 && bytes >= div * step) {
    div *= step;
    unit++;
  }
  if (unit === 0) return `${bytes} ${bytes === 1n ? "byte" : "bytes"}`;
  // Two decimals, trailing zeros dropped.
  const hundredths = (bytes * 100n + div / 2n) / div;
  const text = `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, "0")}`.replace(/\.?0+$/, "");
  return `${text} ${units[unit]}`;
}

export function asSize(bytes: bigint): { iec: string; si: string } | null {
  if (bytes < 0n) return null;
  return { iec: size(bytes, 1024n, IEC), si: size(bytes, 1000n, SI) };
}

/** The character with this code point, when it's one that prints. */
export function asChar(n: bigint): string | null {
  if (n < 0x20n || n > 0x10ffffn || (n >= 0x7fn && n < 0xa0n) || (n >= 0xd800n && n <= 0xdfffn)) return null;
  const code = Number(n);
  return `${String.fromCodePoint(code)} · U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
}
