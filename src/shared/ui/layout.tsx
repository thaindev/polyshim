import type { ReactNode } from "react";
import { toneClass } from ".";
import styles from "./layout.module.css";
import ui from "./ui.module.css";

/** Scrollable area below the tool header. */
export function ToolBody({ children }: { children: ReactNode }) {
  return <div className={styles.body}>{children}</div>;
}

/** Card of labelled option rows. */
export function FieldGrid({ children }: { children: ReactNode }) {
  return <div className={styles.grid}>{children}</div>;
}

export function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span className={styles.label}>{label}</span>
      <div className={styles.row}>{children}</div>
    </>
  );
}

/** Footer status line; `role="status"` so screen readers announce results. */
export function StatusBar({ children }: { children: ReactNode }) {
  return (
    <footer className={styles.statusbar} role="status">
      {children}
    </footer>
  );
}

export function StatusText({ tone, mono, children }: { tone?: "ok" | "error"; mono?: boolean; children: ReactNode }) {
  const className = [toneClass(tone), mono && ui.mono]
    .filter(Boolean)
    .join(" ");
  return <span className={className || undefined}>{children}</span>;
}
