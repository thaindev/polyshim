import { useRef, useState } from "react";

/** Steps kept; older ones are dropped. */
const LIMIT = 100;
/** Edits this close together (typing) undo as one step. */
const TYPING_MS = 1000;

/**
 * Undo / redo over whole snapshots of a tool's state. Call `remember` before
 * each change; `typing` changes close together are merged into one step, so
 * ⌘Z undoes a word typed, not a letter.
 */
export function useUndo<T>(current: T, restore: (snapshot: T) => void, same: (a: T, b: T) => boolean) {
  const [past, setPast] = useState<T[]>([]);
  const [future, setFuture] = useState<T[]>([]);
  const lastTyping = useRef(0);

  const remember = (typing: boolean) => {
    const now = Date.now();
    const merge = typing && now - lastTyping.current < TYPING_MS;
    lastTyping.current = typing ? now : 0;
    if (merge || (past.length > 0 && same(past[past.length - 1], current))) return;
    setPast([...past.slice(-(LIMIT - 1)), current]);
    setFuture([]);
  };

  const undo = () => {
    if (past.length === 0) return;
    lastTyping.current = 0;
    setFuture([current, ...future]);
    setPast(past.slice(0, -1));
    restore(past[past.length - 1]);
  };

  const redo = () => {
    if (future.length === 0) return;
    lastTyping.current = 0;
    setPast([...past, current]);
    setFuture(future.slice(1));
    restore(future[0]);
  };

  return { remember, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0 };
}
