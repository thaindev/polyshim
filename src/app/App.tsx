import { useCallback, useEffect, useRef, useState } from "react";
import { MODULES, isAvailable } from "../modules/registry";
import { onSendToTool } from "../shared/lib/handoff";
import { ShowShortcuts } from "../shared/ui/showShortcuts";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { Sidebar } from "./Sidebar";
import { ToolSlot } from "./ToolSlot";
import styles from "./App.module.css";

const LAST_TOOL_KEY = "polyshim:lastTool";
/** "collapsed" while the sidebar shows only icons. */
const SIDEBAR_KEY = "polyshim:sidebar";

function loadCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "collapsed";
  } catch {
    return false;
  }
}

function initialToolId(): string {
  const fallback = MODULES.find(isAvailable)?.id ?? "";
  try {
    const saved = localStorage.getItem(LAST_TOOL_KEY);
    return MODULES.some((m) => m.id === saved && isAvailable(m)) ? saved! : fallback;
  } catch {
    return fallback;
  }
}

export function App() {
  const [activeId, setActiveId] = useState(initialToolId);
  // Tools opened this session, kept mounted so their data survives switching.
  const [openedIds, setOpenedIds] = useState(() => (activeId ? [activeId] : []));
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const showShortcutsList = useCallback(() => setShowShortcuts(true), []);
  const toggleSidebar = () =>
    setCollapsed((was) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, was ? "open" : "collapsed");
      } catch {
        // Persistence is a convenience only.
      }
      return !was;
    });
  const opened = MODULES.filter((m) => openedIds.includes(m.id) && isAvailable(m));

  const select = (id: string) => {
    setActiveId(id);
    setOpenedIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
    try {
      localStorage.setItem(LAST_TOOL_KEY, id);
    } catch {
      // Persistence is a convenience only.
    }
  };

  // A tool sent text to another one (Notes → JSON …): open that one, or load it
  // hidden so it can take the text (Save to Notes keeps the user where they are).
  const selectRef = useRef(select);
  selectRef.current = select;
  useEffect(
    () =>
      onSendToTool((id, open) => {
        if (open) selectRef.current(id);
        else setOpenedIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
      }),
    [],
  );

  // ⌘/ shows (or hides) the keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== "/") return;
      setShowShortcuts((shown) => !shown);
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={styles.app}>
      <Sidebar activeId={activeId} onSelect={select} onShowShortcuts={() => setShowShortcuts(true)} collapsed={collapsed} onToggle={toggleSidebar} />
      <main className={[styles.main, collapsed && styles.besideRail].filter(Boolean).join(" ")}>
        <ShowShortcuts.Provider value={showShortcutsList}>
          {opened.map((m) => (
            <ToolSlot key={m.id} module={m} active={m.id === activeId} />
          ))}
        </ShowShortcuts.Provider>
        {opened.length === 0 && <p className={styles.empty}>Select a tool</p>}
      </main>
      {showShortcuts && <ShortcutsDialog activeToolId={activeId} onClose={() => setShowShortcuts(false)} />}
    </div>
  );
}
