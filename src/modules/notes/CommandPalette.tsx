import { findCommands, type NoteCommand } from "./model/commands";
import { Palette } from "./Palette";
import styles from "./Palette.module.css";

/** The note's commands (⇧⌘P). `selected`: whether text is selected, which says what a command works on. */
export function CommandPalette(props: { selected: boolean; onRun: (command: NoteCommand) => void; onClose: () => void }) {
  return (
    <Palette
      label="Note commands"
      inputLabel="Command"
      placeholder="Type a command: format, minify…"
      aside={props.selected ? "On the selection" : "On the whole note"}
      find={findCommands}
      keyOf={(c) => c.id}
      render={(c) => (
        <>
          <span className={styles.group}>{c.group}</span>
          {c.title}
        </>
      )}
      empty={(q) => `No command has “${q}”.`}
      onPick={props.onRun}
      onClose={props.onClose}
    />
  );
}
