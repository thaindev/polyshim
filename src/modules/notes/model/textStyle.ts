// How every note's text looks: font, size and line spacing, remembered between launches.

import type { Typography } from "../../../shared/ui/code/CodeEditor";
import type { NoteLanguage } from "./notes";

export interface TextStyle {
  /** "auto": a proportional font for Markdown (written notes), a fixed-width one for the rest. */
  font: "auto" | "mono" | "sans";
  /** In px. */
  size: number;
  spacing: "compact" | "relaxed";
}

export const DEFAULT_TEXT_STYLE: TextStyle = { font: "auto", size: 12, spacing: "compact" };
export const MIN_SIZE = 10;
export const MAX_SIZE = 24;

const KEY = "polyshim:notes:text";

export function loadTextStyle(): TextStyle {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<TextStyle> | null;
    return {
      font: saved?.font === "mono" || saved?.font === "sans" ? saved.font : "auto",
      size: typeof saved?.size === "number" ? withSize(saved.size) : DEFAULT_TEXT_STYLE.size,
      spacing: saved?.spacing === "relaxed" ? "relaxed" : "compact",
    };
  } catch {
    return DEFAULT_TEXT_STYLE;
  }
}

export function saveTextStyle(style: TextStyle) {
  try {
    localStorage.setItem(KEY, JSON.stringify(style));
  } catch {
    // Remembering the choice is a convenience only.
  }
}

/** `size` kept between the smallest and largest. */
export function withSize(size: number): number {
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(size)));
}

/** How much larger a Markdown note is than the size set: it is read as a document, not scanned as code. */
export const MARKDOWN_EXTRA_SIZE = 3;

/** What the editor is given for a note in `language`. */
export function typographyFor(style: TextStyle, language: NoteLanguage): Typography {
  const markdown = language === "markdown";
  const font = style.font === "auto" ? (markdown ? "sans" : "mono") : style.font;
  const relaxed = style.spacing === "relaxed";
  if (markdown) return { font, size: style.size + MARKDOWN_EXTRA_SIZE, lineHeight: relaxed ? 1.9 : 1.65 };
  return { font, size: style.size, lineHeight: relaxed ? 1.8 : 1.5 };
}
