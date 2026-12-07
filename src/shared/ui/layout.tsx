import { type ReactNode, useContext } from "react";
import { toneClass } from ".";
import styles from "./layout.module.css";
import { ShowShortcuts } from "./showShortcuts";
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

/** Footer status line; `role="status"` so screen readers announce results. Ends with ⌘/, the key to the shortcuts. */
export function StatusBar({ children }: { children: ReactNode }) {
  const showShortcuts = useContext(ShowShortcuts);
  return (
    <footer className={styles.statusbar} role="status">
      {children}
      {showShortcuts && (
        <button type="button" className={styles.shortcutsHint} title="Keyboard shortcuts (⌘/)" onClick={showShortcuts}>
          <kbd>⌘/</kbd> Shortcuts
        </button>
      )}
    </footer>
  );
}

export function StatusText({ tone, mono, children }: { tone?: "ok" | "error"; mono?: boolean; children: ReactNode }) {
  const className = [toneClass(tone), mono && ui.mono]
    .filter(Boolean)
    .join(" ");
  return <span className={className || undefined}>{children}</span>;
}
