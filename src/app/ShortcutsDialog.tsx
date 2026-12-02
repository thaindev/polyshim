import { ChevronRight, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { type ShortcutSection, shortcutsFor } from "./shortcuts";
import styles from "./ShortcutsDialog.module.css";

/**
 * The keyboard shortcuts list (⌘/): what works on the screen open now; other tools'
 * shortcuts are folded away. Esc, the close button or a click outside closes it.
 */
export function ShortcutsDialog(props: { activeToolId: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    // The list, not the close button (showModal's pick), so arrows and page keys scroll it.
    list.current?.focus();
  }, []);
  const { sections, others } = shortcutsFor(props.activeToolId);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="shortcuts-title"
      onClose={props.onClose}
      // The dialog itself is only hit outside its content: on the backdrop.
      onClick={(e) => e.target === e.currentTarget && props.onClose()}
    >
      <div className={styles.content}>
        <header className={styles.header}>
          <h2 id="shortcuts-title" className={styles.title}>
            Keyboard shortcuts
          </h2>
          <button type="button" className={styles.close} aria-label="Close" onClick={props.onClose}>
            <X size={14} />
          </button>
        </header>
        <div ref={list} className={styles.sections} tabIndex={-1}>
          {sections.map((s) => (
            <Section key={s.title} section={s} />
          ))}
          {others.length > 0 && (
            <details className={styles.others}>
              <summary>
                <ChevronRight size={12} className={styles.chevron} aria-hidden />
                Other tools <span className={styles.otherNames}>({others.map((s) => s.title).join(", ")})</span>
              </summary>
              {others.map((s) => (
                <Section key={s.title} section={s} />
              ))}
            </details>
          )}
        </div>
      </div>
    </dialog>
  );
}

function Section({ section }: { section: ShortcutSection }) {
  return (
    <section className={styles.section} aria-label={section.title}>
      <h3 className={styles.sectionTitle}>
        {section.title}
        {section.current && <span className={styles.current}>open now</span>}
      </h3>
      <dl className={styles.list}>
        {section.items.map((item) => (
          <div key={item.action} className={styles.row}>
            <dt className={styles.keys}>
              {item.keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </dt>
            <dd className={styles.action}>{item.action}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
