import { ArrowLeftToLine, CircleX, ClipboardPaste, CornerDownRight, RotateCcw, Wand2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { AUTO_RUN_DEBOUNCE_MS, lastResult, useAutoRun } from "../../shared/hooks/useAutoRun";
import { useReceive } from "../../shared/lib/handoff";
import { type JsonError, type JsonRequest, formatJson, isJsonError } from "../../shared/lib/json";
import type { ToolError } from "../../shared/lib/toolError";
import { Button, Checkbox, Segmented, Select, TextInput, ToolHeader } from "../../shared/ui";
import { CodeEditor } from "../../shared/ui/code/CodeEditor";
import { ClearButton, CopyButton, IoLayout, Pane, SaveToNotesButton } from "../../shared/ui/IoPanes";
import { FieldGrid, FieldRow, StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { JsonTree } from "../../shared/ui/tree/JsonTree";
import { META } from "./meta";
import {
  DEFAULT_FORM,
  INDENTS,
  type JsonForm,
  MODES,
  type ResultView,
  VIEWS,
  buildRequest,
  errorContext,
  formatSize,
  isLargeInput,
  sameRequest,
} from "./model/form";
import { invisible } from "./model/invisible";
import { repairJson, unwrapStringified } from "./model/repair";
import styles from "./Json.module.css";

/** The input before a fix or an unescape replaced it, to put it back. */
interface Replaced {
  previous: string;
  notes: string[];
}

export default function JsonView() {
  const [form, setForm] = useState<JsonForm>(DEFAULT_FORM);
  const [view, setView] = useState<ResultView>("text");
  const [replaced, setReplaced] = useState<Replaced | null>(null);
  const [jump, setJump] = useState<{ line: number; column: number; seq: number } | null>(null);
  const update = useCallback((patch: Partial<JsonForm>) => setForm((f) => ({ ...f, ...patch })), []);
  // Typing makes the input the user's own again: nothing to revert to.
  const onInput = useCallback(
    (input: string) => {
      update({ input });
      setReplaced(null);
    },
    [update],
  );
  const request = useMemo(() => buildRequest(form), [form]);

  // Large inputs format on demand (button / ⌘↵) instead of after every pause in typing.
  const large = isLargeInput(form.input);
  const [onDemand, setOnDemand] = useState<JsonRequest | null>(null);
  const formatNow = useCallback(() => setOnDemand(request && { ...request }), [request]);
  const state = useAutoRun(large ? onDemand : request, formatJson, large ? 0 : AUTO_RUN_DEBOUNCE_MS);
  const outdated = large && !sameRequest(onDemand, request);

  // Sizes once per result, not on every keystroke (encoding a large input is O(n)).
  const sizes = useMemo(
    () =>
      state.status === "success"
        ? { input: formatSize(state.request.input), output: formatSize(state.result.output) }
        : null,
    [state],
  );

  const error = state.status === "error" ? state.error : null;
  const output = error ? "" : (lastResult(state)?.output ?? "");
  // JSON written inside a string: valid, but what's wanted is the JSON in it.
  // Only for the input as it is now (not a result still on screen from before a change).
  const stringified = useMemo(() => (state.status === "success" && state.request.input === form.input ? unwrapStringified(form.input) : null), [state, form.input]);

  // The result on screen is from an older input (a new one is on its way).
  const pendingOutput = state.status === "success" && !sameRequest(state.request, request);

  const replace = (input: string, notes: string[]) => {
    setReplaced({ previous: form.input, notes });
    update({ input });
  };
  // Sent from another tool (Notes): what was here can be put back.
  useReceive("json", (text) => (form.input.trim() && form.input !== text ? replace(text, ["Opened from Notes"]) : onInput(text)));
  const revert = () => {
    if (!replaced) return;
    update({ input: replaced.previous });
    setReplaced(null);
  };

  return (
    <>
      <ToolHeader
        title={META.title}
        description={META.description}
        actions={<Segmented label="Mode" options={MODES} value={form.mode} onChange={(mode) => update({ mode })} />}
      />
      <ToolBody>
        <FieldGrid>
          {/* One row: the editors get the height. Indent stays (disabled) when minifying, so nothing moves. */}
          <FieldRow label="Options">
            <Select label="Indent" options={INDENTS} value={form.indent} onChange={(indent) => update({ indent })} disabled={form.mode !== "beautify"} />
            <span title="Nested objects too; array order is kept">
              <Checkbox checked={form.sortKeys} onChange={(sortKeys) => update({ sortKeys })}>
                Sort keys A→Z
              </Checkbox>
            </span>
            <span title="For reading: é instead of \u00e9. Off, strings stay exactly as written.">
              <Checkbox checked={form.unescape} onChange={(unescape) => update({ unescape })}>
                Show {"\\u"} escapes as characters
              </Checkbox>
            </span>
          </FieldRow>
          <FieldRow label="Query">
            <TextInput
              mono
              className={styles.query}
              aria-label="Query"
              placeholder="Only part of it: items[0].sku · $.items[*].price · data.user"
              value={form.query}
              onValueChange={(query) => update({ query })}
            />
          </FieldRow>
        </FieldGrid>
        {replaced && (
          <div className={styles.replaced} role="note">
            <span>
              <strong>Input changed:</strong> {replaced.notes.join(" · ")}
            </span>
            <Button onClick={revert}>
              <RotateCcw size={12} aria-hidden /> Revert
            </Button>
          </div>
        )}
        <IoLayout persistKey="json">
          <Pane label="Input" title="Input" actions={<ClearButton onClear={() => onInput("")} disabled={!form.input} />}>
            <CodeEditor
              label="JSON input"
              value={form.input}
              onChange={onInput}
              placeholder="Paste JSON"
              errorLine={error && isJsonError(error) ? error.line : null}
              jumpTo={jump}
              onModEnter={formatNow}
            />
          </Pane>
          <Pane
            label="Output"
            title={{ beautify: "Beautified", minify: "Minified", escape: "Escaped" }[form.mode]}
            actions={
              <>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label="Use as input"
                  title="Use the result as the input (to keep editing it)"
                  disabled={!output || pendingOutput}
                  onClick={() => {
                    replace(output, ["Replaced the input with the result"]);
                    update({ query: "" });
                  }}
                >
                  <ArrowLeftToLine size={14} />
                </button>
                {large && (
                  <Button variant={outdated ? "primary" : undefined} onClick={formatNow} disabled={!outdated} title="⌘↵">
                    Format
                  </Button>
                )}
                <Segmented label="Result view" options={VIEWS} value={view} onChange={setView} />
                <SaveToNotesButton text={output} />
                {/* One orange button: Format while the result is behind the input, Unescape when the
                    input is JSON inside a string, else Copy. */}
                <CopyButton text={output} primary={!(large && outdated) && !stringified} />
              </>
            }
          >
            {!form.input.trim() ? (
              <StartPanel onInput={(text) => onInput(text)} />
            ) : error ? (
              <ErrorView
                error={error}
                input={form.input}
                onJump={(line, column) => setJump({ line, column, seq: (jump?.seq ?? 0) + 1 })}
                onReplace={replace}
              />
            ) : (
              <>
                {stringified && (
                  <div className={styles.offer} role="note">
                    <span>This is JSON written inside a string.</span>
                    <Button variant="primary" onClick={() => replace(stringified, ["Unescaped the JSON inside the string"])}>
                      <Wand2 size={12} aria-hidden /> Unescape & format
                    </Button>
                  </div>
                )}
                {view === "tree" && output ? <JsonTree text={output} /> : <CodeEditor label="JSON output" value={output} />}
              </>
            )}
          </Pane>
        </IoLayout>
      </ToolBody>
      <StatusBar>
        {outdated ? (
          <span>Large input: press Format or ⌘↵</span>
        ) : (
          <>
            {state.status === "idle" && <span>Waiting for input</span>}
            {state.status === "running" && <span>Formatting…</span>}
            {state.status === "error" && <StatusText tone="error">● Invalid JSON</StatusText>}
            {state.status === "success" && sizes && (
              <>
                <StatusText tone="ok">● Valid JSON</StatusText>
                <span>
                  {sizes.input} → {sizes.output}
                </span>
                {state.request.query && <span>Showing {state.request.query}</span>}
              </>
            )}
          </>
        )}
      </StatusBar>
    </>
  );
}

/**
 * Why the input isn't JSON: where (the line with a caret, a jump to it), and
 * what can be done: unescape JSON written as a string, or fix almost-JSON.
 */
function ErrorView(props: { error: ToolError | JsonError; input: string; onJump: (line: number, column: number) => void; onReplace: (input: string, notes: string[]) => void }) {
  const { error, input } = props;
  const at = isJsonError(error) && error.line > 0 ? error : null;
  // No position: the query is what's wrong, not the JSON; nothing to fix in it.
  const queryError = isJsonError(error) && error.line === 0;
  const context = at ? errorContext(input, at.line, at.column) : null;
  // Looks like a line break or a space, so the message alone wouldn't say what's wrong.
  const odd = invisible(context?.char);
  // Large inputs: only offered when the input isn't many megabytes (each is a pass over all of it).
  const small = input.length < 5_000_000;
  const unwrapped = useMemo(() => (small && !queryError ? unwrapStringified(input) : null), [input, small, queryError]);
  const repair = useMemo(() => (small && !queryError && !unwrapped ? repairJson(input) : null), [input, small, queryError, unwrapped]);

  return (
    <div className={styles.error} role="alert">
      <p className={styles.errorMessage}>
        <CircleX size={14} aria-hidden /> {error.message}
      </p>
      {odd && (
        <p className={styles.fixes}>
          The character there is {odd.code} ({odd.name}, shown as •): it looks like {odd.replacement === "\n" ? "a line break" : odd.replacement === " " ? "a space" : "nothing"}, but JSON doesn't allow it
          between values.
        </p>
      )}
      {at && context && (
        <pre className={styles.context} aria-label="Where the error is">
          <span className={styles.lineNo}>{at.line} │ </span>
          {context.text}
          {"\n"}
          <span className={styles.lineNo}>{" ".repeat(String(at.line).length)} │ </span>
          {" ".repeat(context.caret)}
          <span className={styles.caret}>^</span>
        </pre>
      )}
      <div className={styles.errorActions}>
        {at && (
          <Button onClick={() => props.onJump(at.line, at.column)}>
            <CornerDownRight size={12} aria-hidden /> Go to line {at.line}, column {at.column}
          </Button>
        )}
        {unwrapped && (
          <Button variant="primary" onClick={() => props.onReplace(unwrapped, ["Unescaped the JSON inside the string"])}>
            <Wand2 size={12} aria-hidden /> Unescape JSON
          </Button>
        )}
        {repair && (
          <Button variant="primary" onClick={() => props.onReplace(repair.text, repair.fixes)}>
            <Wand2 size={12} aria-hidden /> Fix & format
          </Button>
        )}
      </div>
      {unwrapped && <p className={styles.fixes}>This is escaped JSON (\" for quotes), as logs write it inside a string.</p>}
      {repair && (
        <ul className={styles.fixes} aria-label="What Fix changes">
          {repair.fixes.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Examples to start from: one of each kind of thing people paste. */
const EXAMPLES = [
  {
    label: "API response",
    text: '{"id":12345678901234567890,"user":{"name":"Ann","email":"ann@example.com","roles":["admin","dev"]},"items":[{"sku":"A-1","qty":2,"price":19.990},{"sku":"B-2","qty":1,"price":5}],"active":true,"note":null}',
  },
  { label: "JavaScript object (needs Fix)", text: "// config.js\nconst config = {\n  name: 'polyshim',\n  debug: True,\n  ports: [3000, 3001,],\n};" },
  { label: "JSON inside a string (from a log)", text: '"{\\"event\\":\\"login\\",\\"user\\":\\"Xin ch\\\\u00e0o\\"}"' },
  { label: "NDJSON (one value per line)", text: '{"level":"info","msg":"started"}\n{"level":"warn","msg":"slow"}\n{"level":"error","msg":"failed"}' },
];

/** Before anything is pasted: what this does, paste, examples. */
function StartPanel({ onInput }: { onInput: (text: string) => void }) {
  const [hint, setHint] = useState<string | null>(null);
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) onInput(text);
      else setHint("The clipboard is empty.");
    } catch {
      setHint("Couldn't read the clipboard: press ⌘V in the input.");
    }
  };
  return (
    <div className={styles.start}>
      <p>Beautify, minify or escape JSON, keeping every digit, key order and duplicate keys. Almost-JSON (comments, single quotes, trailing commas …) can be fixed.</p>
      <div>
        <Button variant="primary" onClick={() => void paste()}>
          <ClipboardPaste size={12} aria-hidden /> Paste from clipboard
        </Button>
      </div>
      {hint && <p className={styles.hint}>{hint}</p>}
      <p className={styles.hint}>Or try an example:</p>
      <ul className={styles.examples}>
        {EXAMPLES.map((e) => (
          <li key={e.label}>
            <button type="button" className={styles.example} onClick={() => onInput(e.text)}>
              {e.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
