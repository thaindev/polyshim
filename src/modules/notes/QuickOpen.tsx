import { Pin } from "lucide-react";
import { editedAgo, matchLine, type Note, search, shownPreview, shownTitle } from "./model/notes";
import { Palette } from "./Palette";
import styles from "./Palette.module.css";

/** Finds a note by its title or text and opens it (⌘P): how to move between notes with the list hidden. */
export function QuickOpen(props: { notes: Note[]; now: number; onOpen: (note: Note) => void; onClose: () => void }) {
  return (
    <Palette
      label="Open a note"
      inputLabel="Note"
      placeholder="Find a note by its title or text"
      find={(q) => search(props.notes, q)}
      keyOf={(n) => n.id}
      render={(n, q) => {
        const title = shownTitle(n);
        const preview = (q && matchLine(n, q)) || shownPreview(n);
        return (
          <>
            {n.pinned && <Pin size={10} fill="currentColor" className={styles.pinned} aria-label="Pinned" />}
            <span className={styles.noteText}>
              <span className={[styles.noteTitle, !title && styles.untitled].filter(Boolean).join(" ")}>{title || "Untitled"}</span>
              {preview && <span className={styles.notePreview}>{preview}</span>}
            </span>
            <span className={styles.end}>{editedAgo(n.updated, props.now)}</span>
          </>
        );
      }}
      empty={(q) => `No note has “${q}”.`}
      onPick={props.onOpen}
      onClose={props.onClose}
    />
  );
}
