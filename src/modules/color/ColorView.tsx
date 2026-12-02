import { Check, X } from "lucide-react";
import { useState } from "react";
import { Banner, Button, SwapButton, TextInput, ToolHeader } from "../../shared/ui";
import { type KeyValue, KeyValueList } from "../../shared/ui/KeyValueList";
import { FieldGrid, FieldRow, StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { META } from "./meta";
import { type Contrast, FORMAT_LABEL, type Rgba, contrast, formats, nearestContrast, parseColor, pickerValue, toHex } from "./model/color";
import styles from "./Color.module.css";

export default function ColorView() {
  const [input, setInput] = useState("");
  const [backInput, setBackInput] = useState("#ffffff");
  const parsed = parseColor(input);
  const back = parseColor(backInput);
  const color = parsed?.ok ? parsed.color : null;
  const background = back?.ok ? back.color : null;

  return (
    <>
      <ToolHeader title={META.title} description={META.description} />
      <ToolBody>
        <FieldGrid>
          <FieldRow label="Color">
            <Picker label="Pick a color" color={color} onPick={setInput} />
            <TextInput
              mono
              className={styles.input}
              aria-label="Color"
              placeholder="#ff5733 · rgb(255 87 51) · hsl(11 100% 60%) · oklch(68% 0.21 34) · tomato"
              value={input}
              onValueChange={setInput}
            />
          </FieldRow>
          <FieldRow label="Background">
            <Picker label="Pick a background" color={background} onPick={setBackInput} />
            <TextInput mono className={styles.input} aria-label="Background" placeholder="#ffffff" value={backInput} onValueChange={setBackInput} />
            <SwapButton
              label="Swap color and background"
              disabled={!input.trim()}
              onClick={() => {
                setInput(backInput);
                setBackInput(input);
              }}
            />
          </FieldRow>
        </FieldGrid>

        {parsed && !parsed.ok && <Banner tone="error">{parsed.error}</Banner>}
        {back && !back.ok && <Banner tone="error">Background: {back.error}</Banner>}
        {parsed?.ok && parsed.clipped && <Banner tone="warning">Outside what screens show (sRGB): shown as the nearest color they can.</Banner>}

        {color ? (
          <div className={styles.groups}>
            <Formats color={color} />
            {background && <ContrastCard color={color} background={background} onUse={setInput} />}
          </div>
        ) : (
          !parsed && <p className={styles.hint}>Type a color in any CSS format (or 0xAARRGGBB, or a name), or pick one.</p>
        )}
      </ToolBody>
      <StatusBar>
        {parsed?.ok ? (
          <>
            <StatusText tone="ok">Read as {FORMAT_LABEL[parsed.format]}</StatusText>
            {parsed.color.a < 1 && <StatusText>{Math.round(parsed.color.a * 100)}% opaque</StatusText>}
          </>
        ) : (
          <StatusText>HEX · RGB · HSL · OKLCH · 0xAARRGGBB · CSS names</StatusText>
        )}
      </StatusBar>
    </>
  );
}

/** The system color picker, shown as a swatch of the current color. */
function Picker({ label, color, onPick }: { label: string; color: Rgba | null; onPick: (hex: string) => void }) {
  return (
    <label className={styles.picker} title={label}>
      <span className={styles.checker}>
        <span style={{ background: color ? toHex(color) : "transparent" }} />
      </span>
      <input type="color" aria-label={label} value={color ? pickerValue(color) : "#000000"} onChange={(e) => onPick(e.target.value)} />
    </label>
  );
}

function Formats({ color }: { color: Rgba }) {
  const f = formats(color);
  const items: KeyValue[] = [
    { label: "HEX", value: f.hex },
    { label: "RGB", value: f.rgb },
    { label: "HSL", value: f.hsl },
    { label: "OKLCH", value: f.oklch },
    { label: "Android / Flutter", value: f.argb, copyLabel: "0xAARRGGBB" },
  ];
  if (f.name) items.push({ label: "Name", value: f.name });
  return (
    <section className={styles.group} aria-label="Formats">
      <div className={`${styles.checker} ${styles.swatch}`}>
        <span style={{ background: f.hex }} />
      </div>
      <KeyValueList items={items} />
    </section>
  );
}

const LEVELS: { key: keyof Omit<Contrast, "ratio">; label: string; need: string }[] = [
  { key: "aa", label: "AA", need: "4.5 : 1" },
  { key: "aaa", label: "AAA", need: "7 : 1" },
  { key: "aaLarge", label: "AA large", need: "3 : 1" },
  { key: "aaaLarge", label: "AAA large", need: "4.5 : 1" },
];

/** The color as text on the background, and how readable that is (WCAG 2). */
function ContrastCard({ color, background, onUse }: { color: Rgba; background: Rgba; onUse: (hex: string) => void }) {
  const result = contrast(color, background);
  // Short of AA (or of AAA once AA passes): the same hue, just light or dark enough.
  const level = !result.aa ? { name: "AA", ratio: 4.5 } : !result.aaa ? { name: "AAA", ratio: 7 } : null;
  const nearest = level && nearestContrast(color, background, level.ratio);
  return (
    <section className={styles.group} aria-label="Contrast">
      <div className={styles.sample} style={{ background: toHex({ ...background, a: 1 }), color: toHex(color) }}>
        <span className={styles.sampleBig}>Aa</span>
        <span>The quick brown fox jumps over the lazy dog</span>
      </div>
      <div className={styles.ratio}>
        <strong>{result.ratio.toFixed(2)} : 1</strong>
        <span>contrast as text on the background</span>
      </div>
      <ul className={styles.levels}>
        {LEVELS.map((l) => (
          <li key={l.key} className={result[l.key] ? styles.pass : styles.fail} title={`Needs ${l.need}`}>
            {result[l.key] ? <Check size={12} aria-label="Pass" /> : <X size={12} aria-label="Fail" />}
            {l.label}
          </li>
        ))}
      </ul>
      {level && nearest && (
        <div className={styles.suggest}>
          <span className={styles.checker}>
            <span style={{ background: toHex(nearest.color) }} />
          </span>
          <span>
            {nearest.lighter ? "Lighter" : "Darker"} for {level.name}: <code>{toHex(nearest.color)}</code> · {nearest.ratio.toFixed(2)} : 1
          </span>
          <Button onClick={() => onUse(toHex(nearest.color))}>Use</Button>
        </div>
      )}
      <p className={styles.note}>Large: 24px, or 18.66px bold. Icons and borders need 3 : 1.</p>
    </section>
  );
}
