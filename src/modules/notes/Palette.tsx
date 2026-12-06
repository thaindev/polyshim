import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import styles from "./Palette.module.css";

/**
 * A list to pick from by typing, near the top of the window as in a code editor: type to
 * narrow it, ↑ / ↓ to move, ↵ to pick, Esc or a click outside to close.
 */
export function Palette<T>(props: {
  /** The dialog's accessible name. */
  label: string;
  /** The field's accessible name. */
  inputLabel: string;
  placeholder: string;
  /** Shown at the end of the field (e.g. what a command works on). */
  aside?: ReactNode;
  /** What `query` finds, best first. */
  find: (query: string) => T[];
  keyOf: (item: T) => string;
  render: (item: T, query: string) => ReactNode;
  /** Said when nothing is found. */
  empty: (query: string) => string;
  onPick: (item: T) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const id = useId();
  const shown = props.find(query);
  const current = shown[Math.min(active, shown.length - 1)];
  const optionId = (item: T) => `${id}-${props.keyOf(item)}`;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (move !== undefined && shown.length) {
      e.preventDefault();
      setActive(Math.max(0, Math.min(shown.length - 1, shown.indexOf(current!) + move)));
    } else if (e.key === "Enter" && current !== undefined) {
      e.preventDefault();
      props.onPick(current);
    }
  };

  return (
    <dialog ref={dialog} className={styles.dialog} aria-label={props.label} onClose={props.onClose} onClick={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className={styles.content}>
        <div className={styles.field}>
          <input
            className={styles.input}
            role="combobox"
            aria-label={props.inputLabel}
            aria-expanded
            aria-controls={`${id}-list`}
            aria-activedescendant={current !== undefined ? optionId(current) : undefined}
            placeholder={props.placeholder}
            spellCheck={false}
            autoComplete="off"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKey}
          />
          {props.aside && <span className={styles.aside}>{props.aside}</span>}
        </div>
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label={props.label} className={styles.list}>
          {shown.map((item, i) => (
            <li
              key={props.keyOf(item)}
              id={optionId(item)}
              role="option"
              aria-selected={item === current}
              className={styles.option}
              onMouseMove={() => setActive(i)}
              // Keeps the focus in the field.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => props.onPick(item)}
            >
              {props.render(item, query)}
            </li>
          ))}
        </ul>
        {shown.length === 0 && <p className={styles.empty}>{props.empty(query.trim())}</p>}
      </div>
    </dialog>
  );
}
