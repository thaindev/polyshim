import { Check, Ellipsis } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./Notes.module.css";

/** The "⋯" button above the notes list and what it opens: what is done to many notes at once, kept out of the way. */
export function ListMenu(props: { keepDays: number; expire: boolean; onExpire: () => void; unpinned: number; onClearUnpinned: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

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

  const { keepDays, expire, unpinned } = props;
  return (
    <div ref={root} className={styles.listMenu}>
      <button type="button" className={styles.iconButton} aria-label="More" aria-expanded={open} title="Clear unpinned notes, delete old ones" onClick={() => setOpen(!open)}>
        <Ellipsis size={14} aria-hidden />
      </button>
      {open && (
        <div className={styles.menu} role="group" aria-label="Notes list">
          <button
            type="button"
            className={styles.menuItem}
            aria-pressed={expire}
            title={
              expire
                ? `On: unpinned notes are deleted ${keepDays} days after their last edit, when Polyshim starts`
                : `Off: notes stay until you delete them`
            }
            onClick={props.onExpire}
          >
            <span className={styles.menuCheck}>{expire && <Check size={12} aria-hidden />}</span>
            Delete unpinned notes after {keepDays} days
          </button>
          <button
            type="button"
            className={styles.menuItem}
            disabled={unpinned === 0}
            title={unpinned ? `Delete the ${unpinned} unpinned note${unpinned === 1 ? "" : "s"}; pinned ones stay (⌘Z undoes it)` : "Every note is pinned"}
            onClick={() => {
              setOpen(false);
              props.onClearUnpinned();
            }}
          >
            <span className={styles.menuCheck} />
            Clear unpinned{unpinned ? ` (${unpinned})` : ""}
          </button>
        </div>
      )}
    </div>
  );
}
