import { describe, expect, it } from "vitest";
import { type Rgba, contrast, formats, parseColor, nearestContrast } from "./color";

const read = (text: string) => {
  const r = parseColor(text);
  if (!r?.ok) throw new Error(r ? r.error : "blank");
  return r;
};
const hexOf = (text: string) => formats(read(text).color).hex;

describe("parseColor", () => {
  it.each([
    ["#ff5733", "#ff5733", "hex"],
    ["#F53", "#ff5533", "hex"],
    ["FF5733", "#ff5733", "hex"],
    ["#ff573380", "#ff573380", "hex"],
    ["rgb(255, 87, 51)", "#ff5733", "rgb"],
    ["rgb(255 87 51 / 50%)", "#ff573380", "rgb"],
    ["rgba(255,87,51,0.5)", "#ff573380", "rgb"],
    ["rgb(100%, 0%, 0%)", "#ff0000", "rgb"],
    ["255, 87, 51", "#ff5733", "rgb"],
    ["hsl(11, 100%, 60%)", "#ff5833", "hsl"],
    ["hsl(0.5turn 100% 50%)", "#00ffff", "hsl"],
    ["oklch(62.8% 0.2577 29.23)", "#ff0000", "oklch"],
    ["oklch(0.628 0.2577 29.23)", "#ff0000", "oklch"],
    ["0xFFFF5733", "#ff5733", "argb"],
    ["0x80FF5733", "#ff573380", "argb"],
    ["Tomato", "#ff6347", "name"],
    ["color: #ff5733;".slice(7), "#ff5733", "hex"],
  ])("%s", (text, hex, format) => {
    expect(hexOf(text)).toBe(hex);
    expect(read(text).format).toBe(format);
  });

  it("is null for blank, and says what it reads otherwise", () => {
    expect(parseColor("  ")).toBeNull();
    expect(parseColor("nope")).toMatchObject({ ok: false, error: expect.stringContaining("#ff5733") });
    expect(parseColor("rgb(1, 2)")).toMatchObject({ ok: false });
    // Three digits without # are a number, not a color.
    expect(parseColor("123")).toMatchObject({ ok: false });
  });

  it("notes colors a screen can't show", () => {
    expect(read("oklch(70% 0.4 150)").clipped).toBe(true);
    expect(read("oklch(70% 0.1 150)").clipped).toBe(false);
    expect(read("rgb(300, 0, 0)").clipped).toBe(true);
  });
});

describe("formats", () => {
  it("writes the color every way", () => {
    expect(formats(read("#ff5733").color)).toEqual({
      hex: "#ff5733",
      rgb: "rgb(255, 87, 51)",
      hsl: "hsl(11, 100%, 60%)",
      oklch: "oklch(68% 0.21 33.7)",
      argb: "0xFFFF5733",
      name: null,
    });
  });

  it("keeps alpha, and names exact CSS colors", () => {
    const f = formats(read("rgba(255, 99, 71, 0.5)").color);
    expect(f).toMatchObject({ hex: "#ff634780", rgb: "rgba(255, 99, 71, 0.5)", hsl: "hsla(9, 100%, 64%, 0.5)", argb: "0x80FF6347", name: null });
    expect(f.oklch).toMatch(/ \/ 0\.5\)$/);
    expect(formats(read("#ff6347").color).name).toBe("tomato");
    expect(formats(read("#00ffff").color).name).toBe("aqua");
  });
});

describe("contrast", () => {
  const c = (text: string): Rgba => read(text).color;

  it("grades text by WCAG 2", () => {
    expect(contrast(c("#000"), c("#fff"))).toEqual({ ratio: 21, aa: true, aaa: true, aaLarge: true, aaaLarge: true });
    expect(contrast(c("#fff"), c("#fff")).ratio).toBe(1);
    // #767676 on white is the classic 4.54 : 1, just AA.
    expect(contrast(c("#767676"), c("#fff"))).toEqual({ ratio: 4.54, aa: true, aaa: false, aaLarge: true, aaaLarge: true });
    expect(contrast(c("#ff5733"), c("#fff"))).toMatchObject({ aa: false, aaLarge: true });
  });

  it("puts a see-through color over the background first", () => {
    expect(contrast(c("rgba(0, 0, 0, 0)"), c("#fff")).ratio).toBe(1);
    expect(contrast(c("rgba(0, 0, 0, 0.5)"), c("#fff")).ratio).toBeCloseTo(3.95, 1);
  });
});

describe("nearestContrast", () => {
  const c = (text: string) => {
    const r = parseColor(text);
    if (!r?.ok) throw new Error(text);
    return r.color;
  };
  const hueOf = (x: Parameters<typeof formats>[0]) => Number(formats(x).oklch.replace(")", "").split(" ")[2]);

  it("darkens a color too light for white, keeping its hue, just enough", () => {
    const n = nearestContrast(c("tomato"), c("#fff"), 4.5)!;
    expect(n.lighter).toBe(false);
    expect(n.ratio).toBeGreaterThanOrEqual(4.5);
    expect(n.ratio).toBeLessThan(4.7);
    expect(Math.abs(hueOf(n.color) - hueOf(c("tomato")))).toBeLessThan(3);
  });

  it("lightens on a dark background", () => {
    const n = nearestContrast(c("#1d4ed8"), c("#111"), 4.5)!;
    expect(n.lighter).toBe(true);
    expect(contrast(n.color, c("#111")).ratio).toBeGreaterThanOrEqual(4.5);
  });

  it("is null when the color already passes, or nothing gets there", () => {
    expect(nearestContrast(c("#000"), c("#fff"), 4.5)).toBeNull();
    expect(nearestContrast(c("#777"), c("#777"), 21.5)).toBeNull();
  });
});
