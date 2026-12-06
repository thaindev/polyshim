import { Minus, Plus, Type } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Segmented } from "../../shared/ui";
import { DEFAULT_TEXT_STYLE, MAX_SIZE, MIN_SIZE, type TextStyle, withSize } from "./model/textStyle";
import styles from "./Notes.module.css";

const FONTS = [
  { value: "auto", label: "Auto" },
  { value: "mono", label: "Mono" },
  { value: "sans", label: "Sans" },
] as const;

const LINE_WRAP = [
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
] as const;

const SPACINGS = [
  { value: "compact", label: "Compact" },
  { value: "relaxed", label: "Relaxed" },
] as const;

/**
 * The "T" button under the note and what it opens: the notes' font, size, line spacing and line
 * wrap. Without `lineWrap` (a Markdown note: it always wraps, as a document) there is no line wrap.
 */
export function TextSettings(props: { style: TextStyle; onChange: (style: TextStyle) => void; lineWrap?: { on: boolean; set: (on: boolean) => void } }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const { style } = props;
  const set = (patch: Partial<TextStyle>) => props.onChange({ ...style, ...patch });

  // Closes on a click elsewhere or Esc.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className={styles.textSettings}>
      <button type="button" className={styles.iconButton} aria-label="Text settings" aria-expanded={open} title="Font, size, line spacing and long lines of the notes" onClick={() => setOpen(!open)}>
        <Type size={14} aria-hidden />
      </button>
      {open && (
        <div className={styles.popover} role="group" aria-label="Text settings">
          <span className={styles.popoverLabel}>Font</span>
          <Segmented label="Font" options={FONTS} value={style.font} onChange={(font) => set({ font })} />
          <span className={styles.popoverLabel}>Size</span>
          <span className={styles.stepper}>
            <button type="button" className={styles.iconButton} aria-label="Smaller" title="Smaller (⌘−)" disabled={style.size <= MIN_SIZE} onClick={() => set({ size: withSize(style.size - 1) })}>
              <Minus size={12} aria-hidden />
            </button>
            <button type="button" className={styles.size} title="Back to the usual size (⌘0)" onClick={() => set({ size: DEFAULT_TEXT_STYLE.size })}>
              {style.size}px
            </button>
            <button type="button" className={styles.iconButton} aria-label="Larger" title="Larger (⌘+)" disabled={style.size >= MAX_SIZE} onClick={() => set({ size: withSize(style.size + 1) })}>
              <Plus size={12} aria-hidden />
            </button>
          </span>
          <span className={styles.popoverLabel}>Spacing</span>
          <Segmented label="Line spacing" options={SPACINGS} value={style.spacing} onChange={(spacing) => set({ spacing })} />
          {props.lineWrap && (
            <>
              <span className={styles.popoverLabel} title="Off: a line longer than the note stays one line, scrolled sideways (logs, minified JSON)">
                Line wrap
              </span>
              <Segmented label="Line wrap" options={LINE_WRAP} value={props.lineWrap.on ? "on" : "off"} onChange={(v) => props.lineWrap?.set(v === "on")} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
