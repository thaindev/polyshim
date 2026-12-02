import { type ReactNode, useMemo, useState } from "react";
import { lastResult, useAutoRun } from "../hooks/useAutoRun";
import { type JsonRequest, formatJson, looksLikeJson } from "../lib/json";
import { lazyComponent, useLazyComponent } from "../lib/lazyComponent";
import { Segmented } from ".";
import { CopyButton, Pane, PaneError, PaneTextarea, SaveToScratchButton } from "./IoPanes";
import type { CodeEditorProps } from "./code/CodeEditor";
import { JsonTree } from "./tree/JsonTree";

// CodeMirror is ~100 KB gzipped: load it only once some output is actually JSON,
// so tools that show plain text (and app startup) don't pay for it.
const codeEditor = lazyComponent<CodeEditorProps>(() => import("./code/CodeEditor").then((m) => m.CodeEditor));

type View = "pretty" | "tree" | "raw";

const VIEWS = [
  { value: "pretty", label: "Pretty" },
  { value: "tree", label: "Tree" },
  { value: "raw", label: "Raw" },
] as const;

/**
 * Read-only result pane for text tools. When the text is valid JSON it is
 * shown beautified with syntax colors and folding, with Pretty / Tree / Raw
 * views; Copy copies the pretty text in Pretty and Tree, the original in Raw.
 */
export function OutputPane(props: {
  title: string;
  text: string;
  error?: string | null;
  /** Extra header controls, placed before the view toggle and Copy. */
  actions?: ReactNode;
  /** `text` belongs to an older input: shown dimmed, and Copy waits for the new result. */
  stale?: boolean;
}) {
  const [view, setView] = useState<View>("pretty");
  const request = useMemo<JsonRequest | null>(
    () => (looksLikeJson(props.text) ? { mode: "beautify", indent: "two", sortKeys: false, input: props.text } : null),
    [props.text],
  );
  const pretty = useAutoRun(request, formatJson, 0);
  // Only valid JSON gets a pretty view; while formatting or on parse errors, show raw text.
  const prettyText = request && pretty.status === "success" ? lastResult(pretty)!.output : null;
  const formatted = !props.error && prettyText !== null && view !== "raw" ? prettyText : null;
  const shown = props.error ? "" : (formatted ?? props.text);
  const CodeEditor = useLazyComponent(codeEditor, formatted !== null);

  return (
    <Pane
      label="Output"
      title={props.title}
      busy={props.stale}
      actions={
        <>
          {props.actions}
          {prettyText !== null && !props.error && (
            <Segmented label="Output view" options={VIEWS} value={view} onChange={setView} />
          )}
          <SaveToScratchButton text={props.stale ? "" : shown} />
          <CopyButton text={props.stale ? "" : shown} />
        </>
      }
    >
      {props.error ? (
        <PaneError message={props.error} />
      ) : formatted !== null && view === "tree" ? (
        <JsonTree text={formatted} />
      ) : formatted !== null ? (
        CodeEditor ? (
          <CodeEditor label="Output text" value={formatted} />
        ) : (
          // Shown for the few ms the editor chunk takes to load the first time.
          <PaneTextarea aria-label="Output text" readOnly value={formatted} />
        )
      ) : (
        <PaneTextarea aria-label="Output text" readOnly value={props.text} />
      )}
    </Pane>
  );
}
