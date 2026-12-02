// Colors as CSS and code write them: read one, write it every other way, and
// check text contrast (WCAG 2).

/** sRGB channels 0–255 (not rounded), alpha 0–1. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export type ColorFormat = "hex" | "rgb" | "hsl" | "oklch" | "argb" | "name";

export const FORMAT_LABEL: Record<ColorFormat, string> = {
  hex: "HEX",
  rgb: "RGB",
  hsl: "HSL",
  oklch: "OKLCH",
  argb: "0xAARRGGBB",
  name: "a CSS color name",
};

export type ParseResult = { ok: true; color: Rgba; format: ColorFormat; clipped: boolean } | { ok: false; error: string };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (n: number, digits = 0) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** A color as typed; null when blank. */
export function parseColor(input: string): ParseResult | null {
  const text = input.trim().toLowerCase().replace(/;$/, "");
  if (!text) return null;

  // #rgb, #rgba, #rrggbb, #rrggbbaa (also without #, as design tools copy it).
  const hex = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text);
  if (hex && (text.startsWith("#") || hex[1].length >= 6)) return ok(fromHex(hex[1]), "hex");

  // Android / Flutter: 0xAARRGGBB (or 0xRRGGBB).
  const argb = /^0x([0-9a-f]{6}|[0-9a-f]{8})$/.exec(text);
  if (argb) {
    const h = argb[1].length === 8 ? argb[1].slice(2) + argb[1].slice(0, 2) : argb[1];
    return ok(fromHex(h), "argb");
  }

  const fn = /^(rgba?|hsla?|oklch)\((.*)\)$/.exec(text);
  if (fn) {
    const parts = args(fn[2]);
    if (!parts) return { ok: false, error: `Can't read the values in ${fn[1]}(…).` };
    if (fn[1].startsWith("rgb")) return rgbArgs(parts);
    if (fn[1].startsWith("hsl")) return hslArgs(parts);
    return oklchArgs(parts);
  }

  // Bare "255, 87, 51" (from a design tool or code).
  const triple = /^(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})$/.exec(text);
  if (triple) return rgbArgs({ values: triple.slice(1), alpha: null });

  const named = NAMED[text];
  if (named !== undefined) return ok(text === "transparent" ? { r: 0, g: 0, b: 0, a: 0 } : fromHex(named), "name");

  return { ok: false, error: "Not a color this reads: try #ff5733, rgb(255 87 51), hsl(11 100% 60%), oklch(68% 0.2 36), 0xFFFF5733 or a name like tomato." };
}

function ok(color: Rgba, format: ColorFormat, clipped = false): ParseResult {
  return { ok: true, color, format, clipped };
}

function fromHex(h: string): Rgba {
  const full = h.length <= 4 ? [...h].map((c) => c + c).join("") : h;
  const n = (i: number) => parseInt(full.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: full.length === 8 ? round(n(6) / 255, 3) : 1 };
}

/** The values inside (…): comma or space separated, alpha after "/" or as a 4th value. */
function args(inner: string): { values: string[]; alpha: string | null } | null {
  const [main, slash, ...rest] = inner.split("/");
  if (rest.length) return null;
  const values = main.trim().split(/\s*,\s*|\s+/).filter(Boolean);
  let alpha = slash?.trim() ?? null;
  if (alpha === null && values.length === 4) alpha = values.pop()!;
  return values.length === 3 ? { values, alpha } : null;
}

/** A number, or a percentage of `full`. */
function num(v: string, full: number): number | null {
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%?)$/.exec(v);
  if (!m) return null;
  return m[2] ? (Number(m[1]) / 100) * full : Number(m[1]);
}

function alphaOf(v: string | null): number | null {
  if (v === null) return 1;
  const a = num(v, 1);
  return a === null ? null : clamp(a, 0, 1);
}

/** Degrees from 120, 120deg, 0.5turn, 2rad. */
function hue(v: string): number | null {
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+))(deg|turn|rad|grad)?$/.exec(v);
  if (!m) return null;
  const n = Number(m[1]);
  const deg = m[2] === "turn" ? n * 360 : m[2] === "rad" ? (n * 180) / Math.PI : m[2] === "grad" ? n * 0.9 : n;
  return ((deg % 360) + 360) % 360;
}

function rgbArgs({ values, alpha }: { values: string[]; alpha: string | null }): ParseResult {
  const [r, g, b] = values.map((v) => num(v, 255));
  const a = alphaOf(alpha);
  if (r === null || g === null || b === null || a === null) return { ok: false, error: "rgb() takes three numbers 0–255 (or percentages) and an optional alpha." };
  const clipped = [r, g, b].some((c) => c < 0 || c > 255);
  return ok({ r: clamp(r, 0, 255), g: clamp(g, 0, 255), b: clamp(b, 0, 255), a }, "rgb", clipped);
}

function hslArgs({ values, alpha }: { values: string[]; alpha: string | null }): ParseResult {
  const h = hue(values[0]);
  const s = num(values[1], 100);
  const l = num(values[2], 100);
  const a = alphaOf(alpha);
  if (h === null || s === null || l === null || a === null) return { ok: false, error: "hsl() takes a hue, saturation % and lightness %, and an optional alpha." };
  return ok({ ...hslToRgb(h, clamp(s, 0, 100), clamp(l, 0, 100)), a }, "hsl");
}

function oklchArgs({ values, alpha }: { values: string[]; alpha: string | null }): ParseResult {
  const l = num(values[0], 1);
  const c = num(values[1], 0.4);
  const h = values[2] === "none" ? 0 : hue(values[2]);
  const a = alphaOf(alpha);
  if (l === null || c === null || h === null || a === null) return { ok: false, error: "oklch() takes lightness (0–1 or %), chroma and hue, and an optional alpha." };
  const { rgb, clipped } = oklchToRgb(clamp(l, 0, 1), Math.max(0, c), h);
  return ok({ ...rgb, a }, "oklch", clipped);
}

function hslToRgb(h: number, s: number, l: number): Omit<Rgba, "a"> {
  const sat = s / 100;
  const light = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => 255 * (light - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
  return { r: f(0), g: f(8), b: f(4) };
}

function rgbToHsl({ r, g, b }: Rgba): [number, number, number] {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === rr ? ((gg - bb) / d) % 6 : max === gg ? (bb - rr) / d + 2 : (rr - gg) / d + 4;
  return [(h * 60 + 360) % 360, s * 100, l * 100];
}

// OKLab (Björn Ottosson): sRGB ↔ linear ↔ LMS ↔ Lab.
const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function rgbToOklch(c: Rgba): [number, number, number] {
  const [r, g, b] = [toLinear(c.r), toLinear(c.g), toLinear(c.b)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  return [L, C, C < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

function oklchToRgb(L: number, C: number, H: number): { rgb: Omit<Rgba, "a">; clipped: boolean } {
  const A = C * Math.cos((H * Math.PI) / 180);
  const B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  // Outside what a screen (sRGB) shows: clipped to the nearest it can.
  const clipped = lin.some((v) => v < -1e-4 || v > 1 + 1e-4);
  const [r, g, b] = lin.map((v) => clamp(fromLinear(clamp(v, 0, 1)), 0, 255));
  return { rgb: { r, g, b }, clipped };
}

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, "0");
const alphaText = (a: number) => String(round(a, 3));

export function toHex(c: Rgba): string {
  return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${c.a < 1 ? hex2(c.a * 255) : ""}`;
}

export interface Formats {
  hex: string;
  rgb: string;
  hsl: string;
  oklch: string;
  argb: string;
  /** The CSS name with exactly this color, if there is one. */
  name: string | null;
}

/** The color written every way. */
export function formats(c: Rgba): Formats {
  const [r, g, b] = [c.r, c.g, c.b].map((v) => Math.round(v));
  const [h, s, l] = rgbToHsl(c);
  const [L, C, H] = rgbToOklch(c);
  const opaque = c.a >= 1;
  const hex = toHex(c);
  return {
    hex,
    rgb: opaque ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alphaText(c.a)})`,
    hsl: opaque ? `hsl(${round(h)}, ${round(s)}%, ${round(l)}%)` : `hsla(${round(h)}, ${round(s)}%, ${round(l)}%, ${alphaText(c.a)})`,
    oklch: `oklch(${round(L * 100, 1)}% ${round(C, 3)} ${round(H, 1)}${opaque ? "" : ` / ${alphaText(c.a)}`})`,
    argb: `0x${hex2(c.a * 255)}${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`.toUpperCase().replace(/^0X/, "0x"),
    name: opaque ? (NAME_OF.get(hex.slice(1)) ?? null) : null,
  };
}

/** Relative luminance (WCAG 2). */
function luminance(c: Rgba): number {
  return 0.2126 * toLinear(c.r) + 0.7152 * toLinear(c.g) + 0.0722 * toLinear(c.b);
}

/** `fg` drawn over `bg` (bg taken as opaque). */
function over(fg: Rgba, bg: Rgba): Rgba {
  const mix = (f: number, b: number) => f * fg.a + b * (1 - fg.a);
  return { r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b), a: 1 };
}

export interface Contrast {
  /** 1–21. */
  ratio: number;
  /** Normal text: 4.5 for AA, 7 for AAA. */
  aa: boolean;
  aaa: boolean;
  /** Large text (24px, or 18.66px bold) and UI parts: 3 for AA, 4.5 for AAA. */
  aaLarge: boolean;
  aaaLarge: boolean;
}

export function contrast(fg: Rgba, bg: Rgba): Contrast {
  const back = { ...bg, a: 1 };
  const [a, b] = [luminance(over(fg, back)), luminance(back)];
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  // Graded on the ratio as shown (4.499 is not 4.5).
  const shown = Math.floor(ratio * 100) / 100;
  return { ratio: shown, aa: shown >= 4.5, aaa: shown >= 7, aaLarge: shown >= 3, aaaLarge: shown >= 4.5 };
}

/**
 * The closest color to `fg` with at least `target` contrast on `bg`: the same hue
 * and chroma (OKLCH), only lighter or darker, whichever needs the smaller change.
 * Null when `fg` already has it, or no lightness gets there.
 */
export function nearestContrast(fg: Rgba, bg: Rgba, target: number): { color: Rgba; ratio: number; lighter: boolean } | null {
  if (contrast(fg, bg).ratio >= target) return null;
  const [L, C, H] = rgbToOklch(fg);
  const at = (l: number): Rgba => {
    // Rounded as written in hex, so the ratio shown is the one of the color copied.
    const { rgb } = oklchToRgb(l, C, H);
    return { r: Math.round(rgb.r), g: Math.round(rgb.g), b: Math.round(rgb.b), a: fg.a };
  };
  const passes = (l: number) => contrast(at(l), bg).ratio >= target;
  const options: { color: Rgba; ratio: number; lighter: boolean; change: number }[] = [];
  for (const end of [0, 1]) {
    if (!passes(end)) continue;
    // Lightness from fg's toward the end: the first that passes is the smallest change.
    let [lo, hi] = [L, end];
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) / 2;
      if (passes(mid)) hi = mid;
      else lo = mid;
    }
    const color = at(hi);
    options.push({ color, ratio: contrast(color, bg).ratio, lighter: end === 1, change: Math.abs(hi - L) });
  }
  options.sort((a, b) => a.change - b.change);
  return options[0] ? { color: options[0].color, ratio: options[0].ratio, lighter: options[0].lighter } : null;
}

/** Value for `<input type="color">` (#rrggbb, no alpha). */
export function pickerValue(c: Rgba): string {
  return toHex({ ...c, a: 1 });
}

// CSS named colors (CSS Color 4), as RRGGBB.
const NAMED: Record<string, string> = Object.fromEntries(
  `aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff
blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c
cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b
darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f
darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222
floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f
grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00
lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3
lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0
lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db
mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa
mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6
palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd
powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460
seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f
steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00
yellowgreen 9acd32 transparent 00000000`
    .split(/\s+/)
    .reduce<[string, string][]>((pairs, word, i, all) => (i % 2 ? pairs : [...pairs, [word, all[i + 1]]]), []),
);

// One name per color (the first listed: "aqua" before "cyan", "gray" before "grey").
const NAME_OF = new Map<string, string>();
for (const [name, hex] of Object.entries(NAMED)) if (!NAME_OF.has(hex) && name !== "transparent") NAME_OF.set(hex, name);
