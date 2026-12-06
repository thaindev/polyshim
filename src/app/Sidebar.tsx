import { Keyboard, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from "react";
import { ThemeToggle } from "../shared/theme/ThemeToggle";
import { SearchField } from "../shared/ui";
import { MODULES, groupModules, isAvailable } from "../modules/registry";
import styles from "./Sidebar.module.css";

/**
 * The tools, grouped, with search (⌘K). Collapsed, only their icons show; ⌘K or the
 * search icon then opens the whole sidebar over the tool until a tool is picked or focus leaves.
 */
export function Sidebar(props: {
  activeId: string;
  onSelect: (id: string) => void;
  onShowShortcuts: () => void;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const [query, setQuery] = useState("");
  /** Opened over the tool while collapsed, to search. */
  const [peek, setPeek] = useState(false);
  const rail = props.collapsed && !peek;
  const asideRef = useRef<HTMLElement>(null);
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
      select(first.id);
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

  const select = (id: string) => {
    props.onSelect(id);
    setPeek(false);
  };

  /** Search: opens the sidebar over the tool first when it is collapsed. */
  const openSearch = () => {
    if (props.collapsed) setPeek(true);
    else searchRef.current?.focus();
  };
  // Once open over the tool, the search box is there to focus.
  useEffect(() => {
    if (peek) searchRef.current?.focus();
  }, [peek]);
  // Expanding for good ends the peek.
  useEffect(() => setPeek(false), [props.collapsed]);

  // ⌘K: search.
  const openSearchRef = useRef(openSearch);
  openSearchRef.current = openSearch;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearchRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggle = (
    <button
      type="button"
      className={styles.footerButton}
      aria-label={props.collapsed ? "Show the sidebar" : "Collapse the sidebar"}
      title={props.collapsed ? "Show the sidebar" : "Collapse the sidebar to icons"}
      onClick={props.onToggle}
    >
      {props.collapsed ? <PanelLeftOpen size={14} aria-hidden /> : <PanelLeftClose size={14} aria-hidden />}
    </button>
  );

  return (
    <div className={[styles.frame, props.collapsed && styles.frameCollapsed].filter(Boolean).join(" ")}>
    <aside
      ref={asideRef}
      className={[styles.sidebar, rail && styles.rail, peek && styles.peek].filter(Boolean).join(" ")}
      // Open over the tool: closes once the focus goes elsewhere, or with Esc.
      onBlur={(e) => peek && !asideRef.current?.contains(e.relatedTarget as Node | null) && setPeek(false)}
      onKeyDown={(e) => {
        if (peek && e.key === "Escape") {
          setPeek(false);
          setQuery("");
        }
      }}
    >
      <div className={styles.titlebar} data-tauri-drag-region />
      {rail ? (
        <button type="button" className={styles.railButton} aria-label="Search tools" title="Search tools (⌘K)" onClick={openSearch}>
          <Search size={15} strokeWidth={1.75} aria-hidden />
        </button>
      ) : (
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
      )}

      <nav ref={navRef} className={styles.nav} aria-label="Tools" onKeyDown={onNavKey}>
        {groups.map(({ group, modules }) => (
          <section key={group.id} className={styles.section} aria-labelledby={`group-${group.id}`}>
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
                  // Collapsed, the name shows only here.
                  title={rail ? m.title : undefined}
                  onClick={() => select(m.id)}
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
        {toggle}
      </footer>
    </aside>
    </div>
  );
}
