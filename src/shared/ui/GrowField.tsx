import { useLayoutEffect, useRef, useState } from "react";
import { TextArea } from ".";
import styles from "./grow.module.css";

/**
 * Ref for a textarea that is resized to fit `value` (no inner scrollbar), up
 * to `maxLines` (then it scrolls), or held to one line when `oneLine`; `more`
 * tells whether text is then hidden.
 */
export function useAutoHeight(value: string, oneLine = false, maxLines?: number) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto"; // one row (rows={1})
    if (oneLine) {
      // Not wrapped (wrap="off"): anything past the width is hidden.
      el.scrollLeft = 0;
      setMore(el.scrollWidth > el.clientWidth);
    } else {
      const frame = el.offsetHeight - el.clientHeight;
      let height = el.scrollHeight;
      if (maxLines) {
        const style = getComputedStyle(el);
        const cap = maxLines * parseFloat(style.lineHeight) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
        if (cap > 0 && height > cap) height = cap;
      }
      el.style.height = `${height + frame}px`;
      el.style.overflowY = height < el.scrollHeight ? "auto" : "";
      setMore(false);
    }
  }, [value, oneLine, maxLines]);
  return { ref, more };
}

/**
 * One-line field that grows to show long values (tokens, URLs) in full; long
 * words wrap anywhere. Enter does not add a line break. With `clamp`, it stays
 * one line (ending in "…") until focused, so long lists stay short.
 */
export function GrowField(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  clamp?: boolean;
  /** Grow up to this many lines, then scroll (for values that can be very long, like URLs). */
  maxLines?: number;
}) {
  const [focused, setFocused] = useState(false);
  const oneLine = !!props.clamp && !focused;
  const { ref, more } = useAutoHeight(props.value, oneLine, props.maxLines);
  const field = (
    <TextArea
      ref={ref}
      mono
      rows={1}
      wrap={oneLine ? "off" : undefined}
      className={styles.grow}
      aria-label={props.label}
      placeholder={props.placeholder}
      value={props.value}
      onValueChange={props.onChange}
      onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      title={more ? props.value : undefined}
    />
  );
  if (!props.clamp) return field;
  return (
    <div className={styles.clamp} data-more={more || undefined}>
      {field}
    </div>
  );
}
