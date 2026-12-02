import { useEffect, useRef, useState } from "react";
import { MODULES, isAvailable } from "../modules/registry";
import { onSendToTool } from "../shared/lib/handoff";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { Sidebar } from "./Sidebar";
import { ToolSlot } from "./ToolSlot";
import styles from "./App.module.css";

const LAST_TOOL_KEY = "polyshim:lastTool";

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

  // A tool sent text to another one (Scratch → JSON …): open that one, or load it
  // hidden so it can take the text (Save to Scratch keeps the user where they are).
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
      if (!e.metaKey || e.key !== "/") return;
      e.preventDefault();
      setShowShortcuts((shown) => !shown);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={styles.app}>
      <Sidebar activeId={activeId} onSelect={select} onShowShortcuts={() => setShowShortcuts(true)} />
      <main className={styles.main}>
        {opened.map((m) => (
          <ToolSlot key={m.id} module={m} active={m.id === activeId} />
        ))}
        {opened.length === 0 && <p className={styles.empty}>Select a tool</p>}
      </main>
      {showShortcuts && <ShortcutsDialog activeToolId={activeId} onClose={() => setShowShortcuts(false)} />}
    </div>
  );
}
