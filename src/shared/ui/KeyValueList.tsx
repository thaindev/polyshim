import type { ReactNode } from "react";
import { CopyIconButton } from ".";
import styles from "./kv.module.css";

export interface KeyValue {
  label: string;
  /** What Copy copies, and what is shown unless `display` is given. */
  value: string;
  /** Shown instead of `value`, e.g. 1,610,612,736 while Copy gives 1610612736. */
  display?: string;
  /** Names the copy button ("Copy …"); defaults to `label`. */
  copyLabel?: string;
  /** Shown after the value (e.g. "Match"), so the label column stays narrow. */
  badge?: ReactNode;
  /** False for values nobody copies (a type name, a version). Default true. */
  copy?: boolean;
  /** Highlights the row, e.g. the digest that matches. */
  tone?: "ok";
}

/**
 * Compact label / value rows (label column, monospace value, copy button right
 * after the value), separated by hairlines. Shared by tools that show several
 * derived values: URL parts, digests, time formats, id details.
 */
export function KeyValueList({ items, label }: { items: readonly KeyValue[]; label?: string }) {
  return (
    <dl className={styles.list} aria-label={label}>
      {items.map((item, i) => {
        const name = item.copyLabel ?? item.label;
        const tone = item.tone === "ok" ? styles.ok : "";
        return (
          // By position too: labels can repeat (query ?tag=1&tag=2).
          <div key={`${i}:${name}`} className={styles.row}>
            <dt className={tone}>{item.label}</dt>
            <dd className={tone}>
              <code>{item.display ?? item.value}</code>
              {item.badge}
              {item.copy !== false && <CopyIconButton label={name} value={item.value} />}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
