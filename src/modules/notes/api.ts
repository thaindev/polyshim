import { invoke } from "@tauri-apps/api/core";

/** The notes file's text; empty before the first save. */
export const loadNotesFile = () => invoke<string>("notes_load");

export const saveNotesFile = (data: string) => invoke<void>("notes_save", { data });

/** Moves an unreadable notes file aside so a new one can start; where it went. */
export const setAsideNotesFile = () => invoke<string>("notes_set_aside");
