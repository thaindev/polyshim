import { Keyboard } from "lucide-react";
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from "react";
import { ThemeToggle } from "../shared/theme/ThemeToggle";
import { SearchField } from "../shared/ui";
import { MODULES, groupModules, isAvailable } from "../modules/registry";
import styles from "./Sidebar.module.css";

export function Sidebar(props: { activeId: string; onSelect: (id: string) => void; onShowShortcuts: () => void }) {
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const groups = groupModules(MODULES, query);
  const items = () => [...(navRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];

  // Search: Enter opens the first match, ↓ moves into the list.
  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      const first = groups.flatMap((g) => g.modules).find(isAvailable);
      if (!first) return;
      e.preventDefault();
      props.onSelect(first.id);
      setQuery("");
      searchRef.current?.blur();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      items()[0]?.focus();
    }
  };

  // List: ↑ / ↓ move between tools (↑ from the first goes back to search); Enter / Space open one.
  const onNavKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? Math.min(i + 1, list.length - 1) : i - 1;
    if (next < 0) searchRef.current?.focus();
    else list[next]?.focus();
  };

  // ⌘K focuses search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <aside className={styles.sidebar}>
      <div className={styles.titlebar} data-tauri-drag-region />
      <SearchField
        ref={searchRef}
        className={styles.search}
        label="Search tools"
        placeholder="Search tools"
        value={query}
        onValueChange={setQuery}
        onKeyDown={onSearchKey}
        shortcut="⌘K"
      />

      <nav ref={navRef} className={styles.nav} aria-label="Tools" onKeyDown={onNavKey}>
        {groups.map(({ group, modules }) => (
          <section key={group.id} aria-labelledby={`group-${group.id}`}>
            <h2 id={`group-${group.id}`} className={styles.group}>
              {group.title}
            </h2>
            {modules.map((m) => {
              const available = isAvailable(m);
              return (
                <button
                  key={m.id}
                  type="button"
                  className={styles.item}
                  aria-current={m.id === props.activeId ? "page" : undefined}
                  disabled={!available}
                  onClick={() => props.onSelect(m.id)}
                >
                  <m.icon className={styles.icon} size={15} strokeWidth={1.75} aria-hidden />
                  <span className={styles.label}>{m.title}</span>
                  {!available && <span className={styles.soon}>soon</span>}
                </button>
              );
            })}
          </section>
        ))}
        {groups.length === 0 && <p className={styles.empty}>No tools match “{query}”</p>}
      </nav>

      <footer className={styles.footer}>
        <ThemeToggle />
        <button type="button" className={styles.footerButton} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (⌘/)" onClick={props.onShowShortcuts}>
          <Keyboard size={14} aria-hidden />
        </button>
      </footer>
    </aside>
  );
}
