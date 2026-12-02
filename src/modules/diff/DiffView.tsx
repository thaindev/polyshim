import { ChevronsUpDown } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { lastResult, useAutoRun } from "../../shared/hooks/useAutoRun";
import { Banner, Button, Checkbox, Segmented, SwapButton, ToolHeader } from "../../shared/ui";
import { ClearButton, IoLayout, Pane, PaneTextarea } from "../../shared/ui/IoPanes";
import { FieldGrid, FieldRow, StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { type Part, type Row, collapse, toSplit } from "./model/diff";
import { type DiffRequest, runDiff } from "./model/run";
import { META } from "./meta";
import styles from "./Diff.module.css";

type View = "unified" | "split";
const VIEWS = [
  { value: "unified", label: "Unified" },
  { value: "split", label: "Split" },
] as const satisfies readonly { value: View; label: string }[];

export default function DiffView() {
  const [original, setOriginal] = useState("");
  const [changed, setChanged] = useState("");
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [json, setJson] = useState(false);
  const [view, setView] = useState<View>("unified");
  const [showAll, setShowAll] = useState(false);

  const request = useMemo<DiffRequest | null>(
    () => (original || changed ? { original, changed, ignoreWhitespace, ignoreCase, json } : null),
    [original, changed, ignoreWhitespace, ignoreCase, json],
  );
  const state = useAutoRun(request, runDiff);
  const result = state.status === "error" || !request ? null : lastResult(state);
  const rows = useMemo(() => (result ? (showAll ? result.rows : collapse(result.rows)) : []), [result, showAll]);
  const identical = !!result && !result.tooBig && result.added === 0 && result.removed === 0;
  // Same lines, but line endings or the final newline differ: not "Identical".
  const notes = result?.notes ?? [];
  const folded = rows.some((r) => r.kind === "skip");

  return (
    <>
      <ToolHeader
        title={META.title}
        description={META.description}
        actions={
          <SwapButton
            label="Swap sides (original ↔ changed)"
            disabled={!original && !changed}
            onClick={() => {
              setOriginal(changed);
              setChanged(original);
            }}
          />
        }
      />
      <ToolBody>
        <FieldGrid>
          <FieldRow label="Compare">
            <Checkbox checked={ignoreWhitespace} onChange={setIgnoreWhitespace}>
              Ignore whitespace
            </Checkbox>
            <Checkbox checked={ignoreCase} onChange={setIgnoreCase}>
              Ignore case
            </Checkbox>
            <Checkbox checked={json} onChange={setJson}>
              As JSON (format and sort keys first)
            </Checkbox>
          </FieldRow>
        </FieldGrid>
        <IoLayout persistKey="diff">
          <Pane label="Original" title="Original" actions={<ClearButton onClear={() => setOriginal("")} disabled={!original} />}>
            <PaneTextarea aria-label="Original text" placeholder="Paste the original text" value={original} onChange={(e) => setOriginal(e.target.value)} />
          </Pane>
          <Pane label="Changed" title="Changed" actions={<ClearButton onClear={() => setChanged("")} disabled={!changed} />}>
            <PaneTextarea aria-label="Changed text" placeholder="Paste the changed text" value={changed} onChange={(e) => setChanged(e.target.value)} />
          </Pane>
        </IoLayout>

        {state.status === "error" && request && <Banner tone="error">{state.error.message}</Banner>}
        {result?.tooBig && (
          <Banner tone="warning">These texts are too large and different to compare quickly. Try smaller parts.</Banner>
        )}
        {result && !result.tooBig && (
          <section className={styles.result} aria-label="Differences">
            <div className={styles.resultHead}>
              <h2 className={styles.resultTitle}>Differences</h2>
              {identical ? (
                <span className={`${styles.stat} ${notes.length ? "" : styles.statSame}`}>{notes.length ? "Same lines" : "Identical"}</span>
              ) : (
                <>
                  <span className={`${styles.stat} ${styles.statAdded}`}>+{result.added}</span>
                  <span className={`${styles.stat} ${styles.statRemoved}`}>−{result.removed}</span>
                </>
              )}
              {/* View controls sit with the result they change. */}
              {!identical && (
                <div className={styles.toggle}>
                  {(folded || showAll) && (
                    <Button onClick={() => setShowAll((s) => !s)}>
                      <ChevronsUpDown size={12} aria-hidden /> {showAll ? "Hide unchanged lines" : "Show all lines"}
                    </Button>
                  )}
                  <Segmented label="Diff view" options={VIEWS} value={view} onChange={setView} />
                </div>
              )}
            </div>
            {notes.length > 0 && (
              <ul className={styles.notes} aria-label="Other differences">
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
            {!identical && (view === "unified" ? <Unified rows={rows} /> : <Split rows={rows} />)}
          </section>
        )}
      </ToolBody>
      <StatusBar>
        {!request && <span>Paste two texts to compare</span>}
        {request && state.status === "running" && !result && <span>Comparing…</span>}
        {request && state.status === "error" && <StatusText tone="error">● Cannot compare</StatusText>}
        {identical && !notes.length && <StatusText tone="ok">● No differences</StatusText>}
        {identical && notes.length > 0 && <span>Same lines · see the note above</span>}
        {result && !identical && !result.tooBig && (
          <span>
            {result.added} line{result.added === 1 ? "" : "s"} added · {result.removed} removed
          </span>
        )}
      </StatusBar>
    </>
  );
}

function Unified({ rows }: { rows: Row[] }) {
  return (
    <div className={styles.table} role="table" aria-label="Unified diff">
      {rows.map((r, i) =>
        r.kind === "skip" ? (
          <Skip key={i} count={r.count} />
        ) : (
          <div key={i} className={`${styles.line} ${styles[r.kind]}`} role="row">
            <span className={styles.no}>{r.kind === "added" ? "" : r.oldNo}</span>
            <span className={styles.no}>{r.kind === "removed" ? "" : r.newNo}</span>
            <span className={styles.sign} aria-label={SIGN_LABELS[r.kind]}>
              {SIGNS[r.kind]}
            </span>
            <Text row={r} />
          </div>
        ),
      )}
    </div>
  );
}

function Split({ rows }: { rows: Row[] }) {
  return (
    <div className={`${styles.table} ${styles.splitTable}`} role="table" aria-label="Side-by-side diff">
      {toSplit(rows).map((pair, i) =>
        pair.left?.kind === "skip" ? (
          <Skip key={i} count={pair.left.count} />
        ) : (
          <div key={i} className={styles.splitRow} role="row">
            {[pair.left, pair.right].map((r, side) => (
              <Fragment key={side}>
                {r && r.kind !== "skip" ? (
                  <div className={`${styles.line} ${styles.half} ${styles[r.kind]}`}>
                    <span className={styles.no}>{lineNo(r, side)}</span>
                    <span className={styles.sign}>{SIGNS[r.kind]}</span>
                    <Text row={r} side={side === 0 ? "old" : "new"} />
                  </div>
                ) : (
                  <div className={`${styles.line} ${styles.half} ${styles.empty}`} />
                )}
              </Fragment>
            ))}
          </div>
        ),
      )}
    </div>
  );
}

/** Left column shows original line numbers, right column the changed ones. */
function lineNo(r: Exclude<Row, { kind: "skip" }>, side: number): number | "" {
  if (side === 0) return "oldNo" in r ? r.oldNo : "";
  return "newNo" in r ? r.newNo : "";
}

const SIGNS = { same: " ", removed: "−", added: "+" } as const;
const SIGN_LABELS = { same: "unchanged", removed: "removed", added: "added" } as const;

/** `side` picks the original's own text for unchanged lines that differ only in ignored whitespace or case. */
function Text({ row, side = "new" }: { row: Exclude<Row, { kind: "skip" }>; side?: "old" | "new" }) {
  const parts: Part[] | undefined = row.kind === "same" ? undefined : row.parts;
  const text = row.kind === "same" && side === "old" ? (row.oldText ?? row.text) : row.text;
  return (
    <code className={styles.text}>
      {parts
        ? parts.map((p, i) => (p.changed ? <mark key={i} className={styles.word}>{p.text}</mark> : <Fragment key={i}>{p.text}</Fragment>))
        : text || " "}
    </code>
  );
}

function Skip({ count }: { count: number }) {
  return (
    <div className={styles.skip} role="row">
      ⋯ {count} unchanged line{count === 1 ? "" : "s"}
    </div>
  );
}
