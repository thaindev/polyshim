import { createContext } from "react";

/** Opens the keyboard shortcuts (given by the app): every tool's footer says its key. Its own file: a component file exporting it can't hot-reload. */
export const ShowShortcuts = createContext<(() => void) | null>(null);
