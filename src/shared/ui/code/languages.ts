// Syntax modes for generated code, loaded on first use so editors showing JSON
// or plain text (and app startup) don't carry them.

import { StreamLanguage, type StreamParser } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { tags } from "@lezer/highlight";

export type CodeLanguage = "javascript" | "typescript" | "python" | "csharp" | "go" | "powershell" | "shell" | "yaml" | "jwt";

export async function loadLanguage(language: CodeLanguage): Promise<Extension> {
  switch (language) {
    case "javascript":
      return define((await import("@codemirror/legacy-modes/mode/javascript")).javascript);
    case "typescript":
      return define((await import("@codemirror/legacy-modes/mode/javascript")).typescript);
    case "yaml":
      return define((await import("@codemirror/legacy-modes/mode/yaml")).yaml);
    case "python":
      return define((await import("@codemirror/legacy-modes/mode/python")).python);
    case "csharp":
      return define((await import("@codemirror/legacy-modes/mode/clike")).csharp);
    case "go":
      return define((await import("@codemirror/legacy-modes/mode/go")).go);
    case "powershell":
      return define((await import("@codemirror/legacy-modes/mode/powershell")).powerShell);
    case "shell":
      return define((await import("@codemirror/legacy-modes/mode/shell")).shell);
    case "jwt":
      return define((await import("./jwtMode")).jwtMode);
  }
}

/**
 * Legacy modes name some tokens in two parts ("… property"); CodeMirror maps
 * "property" alone but not as a part, and warns. Naming it here colors those
 * tokens too.
 */
function define<T>(mode: StreamParser<T>): Extension {
  return StreamLanguage.define({ ...mode, tokenTable: { property: tags.propertyName, ...mode.tokenTable } });
}
