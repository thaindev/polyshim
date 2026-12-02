import { BookOpen } from "lucide-react";
import { useMemo, useState } from "react";
import { freshResult, isPending, lastResult, useAutoRun } from "../../shared/hooks/useAutoRun";
import { Button, Checkbox, Segmented, Select, SwapButton, TextInput, ToolHeader } from "../../shared/ui";
import { CodeEditor } from "../../shared/ui/code/CodeEditor";
import { ClearButton, CopyButton, IoLayout, Pane, PaneError, SaveToScratchButton } from "../../shared/ui/IoPanes";
import { FieldGrid, FieldRow, StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { type Delimiter, detectDelimiter, splitRecords } from "./model/csv";
import {
  type ConvertRequest,
  DELIMITERS,
  INPUT_FORMATS,
  type InputFormat,
  OUTPUT_FORMATS,
  type OutputFormat,
  convert,
  looksLike,
} from "./model/convert";
import { META } from "./meta";
import styles from "./Data.module.css";

const LABELS: Record<OutputFormat, string> = { json: "JSON", yaml: "YAML", csv: "CSV", typescript: "TypeScript" };
const COLORS = { json: "json", yaml: "yaml", csv: "text", typescript: "typescript" } as const;

/** "3 rows · 4 columns" for CSV text (header row not counted); null when it can't be read. */
function csvShape(text: string): string | null {
  try {
    const rows = splitRecords(text, detectDelimiter(text));
    if (rows.length === 0) return null;
    const n = rows.length - 1;
    return `${n.toLocaleString()} row${n === 1 ? "" : "s"} · ${rows[0].length} column${rows[0].length === 1 ? "" : "s"}`;
  } catch {
    return null;
  }
}

const PLACEHOLDERS: Record<InputFormat, string> = {
  json: '{ "name": "polyshim", "tags": ["a", "b"] }',
  yaml: "name: polyshim\ntags:\n  - a\n  - b",
  csv: "id,name\n1,Ann\n2,Bob",
};

export default function DataView() {
  const [input, setInput] = useState("");
  const [from, setFrom] = useState<InputFormat>("json");
  const [to, setTo] = useState<OutputFormat>("yaml");
  const [inferTypes, setInferTypes] = useState(true);
  const [delimiter, setDelimiter] = useState<Delimiter>(",");
  const [rootName, setRootName] = useState("Root");

  const request = useMemo<ConvertRequest | null>(
    () => (input.trim() ? { input, from, to, inferTypes, delimiter, rootName } : null),
    [input, from, to, inferTypes, delimiter, rootName],
  );
  const state = useAutoRun(request, convert);
  const output = state.status === "error" || !request ? "" : (lastResult(state) ?? "");
  // Swap and Copy use only the output of the current input and formats, never an older one still on screen.
  const fresh = freshResult(state, request);
  const pending = isPending(state, request);
  const options = from === "csv" || to === "csv" || to === "typescript";
  // It doesn't read as the format picked, but plainly is another one.
  const looks = state.status === "error" && request ? looksLike(input) : null;
  const suggestion = looks && looks !== from ? looks : null;
  const csvText = from === "csv" ? input : to === "csv" ? fresh : null;
  const shape = csvText && state.status === "success" && !pending ? csvShape(csvText) : null;

  const pickFrom = (f: InputFormat) => {
    setFrom(f);
    if (f === to) setTo(f === "json" ? "yaml" : "json");
  };
  const pickTo = (t: OutputFormat) => {
    setTo(t);
    if (t === from) setFrom(t === "json" ? "yaml" : "json");
  };
  // Feeds the output back in, the other way round (not for TypeScript, which is not an input).
  const swap = () => {
    if (to === "typescript" || fresh === null) return;
    setFrom(to);
    setTo(from);
    setInput(fresh);
  };

  return (
    <>
      <ToolHeader
        title={META.title}
        description={META.description}
        actions={
          <div className={styles.direction}>
            {/* Each label stays with its bar when the header wraps. */}
            <span className={styles.side}>
              <span className={styles.directionLabel}>From</span>
              <Segmented label="From" options={INPUT_FORMATS} value={from} onChange={pickFrom} />
            </span>
            <SwapButton
              label={to === "typescript" ? "TypeScript cannot be converted back" : "Convert the output back (use it as input)"}
              disabled={to === "typescript" || !fresh}
              onClick={swap}
            />
            <span className={styles.side}>
              <span className={styles.directionLabel}>To</span>
              <Segmented label="To" options={OUTPUT_FORMATS} value={to} onChange={pickTo} />
            </span>
          </div>
        }
      />
      <ToolBody>
        {suggestion && (
          <div className={styles.offer} role="note">
            <span>This looks like {LABELS[suggestion]}, not {LABELS[from]}.</span>
            <Button onClick={() => pickFrom(suggestion)}>
              <BookOpen size={12} aria-hidden /> Read as {LABELS[suggestion]}
            </Button>
          </div>
        )}
        {options && (
          <FieldGrid>
            {from === "csv" && (
              <FieldRow label="CSV in">
                <Checkbox checked={inferTypes} onChange={setInferTypes}>
                  Turn numbers, true/false and null into JSON values
                </Checkbox>
              </FieldRow>
            )}
            {to === "csv" && (
              <FieldRow label="CSV out">
                <Select label="Delimiter" options={DELIMITERS} value={delimiter} onChange={setDelimiter} />
                <span className={styles.hint}>Nested objects become dotted columns; arrays are written as JSON.</span>
              </FieldRow>
            )}
            {to === "typescript" && (
              <FieldRow label="Type name">
                <TextInput mono aria-label="Root type name" value={rootName} onValueChange={setRootName} className={styles.name} />
              </FieldRow>
            )}
          </FieldGrid>
        )}
        <IoLayout persistKey="data">
          <Pane label="Input" title={LABELS[from]} actions={<ClearButton onClear={() => setInput("")} disabled={!input} />}>
            {/* Same editor as the output and the JSON tool: line numbers, search, JSON colors. */}
            <CodeEditor
              key={from}
              label="Input text"
              placeholder={PLACEHOLDERS[from]}
              value={input}
              onChange={setInput}
              language={COLORS[from]}
            />
          </Pane>
          <Pane label="Output" title={LABELS[to]} busy={pending} actions={<><SaveToScratchButton text={fresh ?? ""} /><CopyButton text={fresh ?? ""} /></>}>
            {state.status === "error" && request ? (
              <PaneError message={state.error.message} />
            ) : (
              <CodeEditor key={to} label="Output text" value={output} language={COLORS[to]} />
            )}
          </Pane>
        </IoLayout>
      </ToolBody>
      <StatusBar>
        {!request && <span>Waiting for input</span>}
        {pending && <span>Converting…</span>}
        {request && state.status === "error" && <StatusText tone="error">● Cannot convert</StatusText>}
        {request && state.status === "success" && !pending && (
          <StatusText tone="ok">
            ● {LABELS[from]} → {LABELS[to]}
          </StatusText>
        )}
        {shape && <span>{shape}</span>}
      </StatusBar>
    </>
  );
}
