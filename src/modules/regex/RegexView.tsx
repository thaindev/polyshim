import { useMemo, useState } from "react";
import { lastResult, useAutoRun } from "../../shared/hooks/useAutoRun";
import { Checkbox, CopyIconButton, Select, TextInput, ToolHeader } from "../../shared/ui";
import { ClearButton, IoLayout, Pane, PaneError, PaneTextarea } from "../../shared/ui/IoPanes";
import { FieldGrid, FieldRow, StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { FLAGS, MAX_MATCHES, type Match, PRESETS, type RegexRequest, groupParts, parseLiteral, segments, toCode, toggleFlag, unclosed } from "./model/regex";
import { runRegex } from "./model/run";
import { META } from "./meta";
import styles from "./Regex.module.css";

/** Highlighting very long texts would create too many DOM nodes; the match list still works. */
const MAX_HIGHLIGHT_CHARS = 200_000;
const PRESET_OPTIONS = [{ value: "", label: "Common patterns…" }, ...PRESETS.map((p) => ({ value: p.name, label: p.name }))];

/** Keeps the text the matches were found in: a kept result may be older than the current input, and its indices only fit its own text. */
const run = (request: RegexRequest) => runRegex(request).then((result) => ({ ...result, text: request.text }));

export default function RegexView() {
  const [pattern, setPattern] = useState("");
  const [flags, setFlags] = useState("g");
  const [text, setText] = useState("");
  const [replacement, setReplacement] = useState("");
  /** Separate from the text so an empty replacement (delete the matches) can be previewed. */
  const [replacing, setReplacing] = useState(false);

  const request = useMemo<RegexRequest | null>(
    () => (pattern ? { pattern, flags, text, replacement: replacing ? replacement : null } : null),
    [pattern, flags, text, replacement, replacing],
  );
  const state = useAutoRun(request, run, 150);
  const result = state.status === "error" || !request ? null : lastResult(state);
  const count = result?.matches.length ?? 0;
  const code = useMemo(() => (pattern ? toCode(pattern, flags) : null), [pattern, flags]);

  const toggle = (flag: string) => setFlags((f) => toggleFlag(f, flag));
  const invalid = state.status === "error" && !!request && state.error.code === "invalidPattern";
  // Where the bracket that's never closed opens, for the error.
  const open = invalid ? unclosed(pattern) : null;
  const errorMessage = state.status === "error" ? (open ? `${state.error.message} (the ${open.char} at column ${open.column} is never closed)` : state.error.message) : "";

  return (
    <>
      <ToolHeader title={META.title} description={META.description} />
      <ToolBody>
        <FieldGrid>
          <FieldRow label="Pattern">
            <div className={styles.pattern}>
              <span className={styles.slash}>/</span>
              <TextInput
                mono
                className={styles.patternInput}
                aria-label="Pattern"
                aria-invalid={invalid || undefined}
                placeholder="(?<year>\d{4})-(\d{2}) or paste /…/gi"
                value={pattern}
                onValueChange={setPattern}
                onPaste={(e) => {
                  // A pasted literal (e.g. copied from code) replaces the pattern and sets its flags.
                  const literal = parseLiteral(e.clipboardData.getData("text"));
                  if (!literal) return;
                  e.preventDefault();
                  setPattern(literal.pattern);
                  setFlags(literal.flags);
                }}
              />
              <span className={styles.slash}>/{flags}</span>
            </div>
          </FieldRow>
          <FieldRow label="Flags">
            <div className={styles.flags} role="group" aria-label="Flags">
              {FLAGS.map((f) => (
                <button
                  key={f.flag}
                  type="button"
                  className={styles.flag}
                  aria-pressed={flags.includes(f.flag)}
                  aria-label={`${f.flag}: ${f.name}`}
                  title={`${f.name}: ${f.hint}`}
                  onClick={() => toggle(f.flag)}
                >
                  {f.flag}
                </button>
              ))}
            </div>
            <Select
              label="Common patterns"
              options={PRESET_OPTIONS}
              value=""
              onChange={(name) => {
                const p = PRESETS.find((x) => x.name === name);
                if (p) {
                  setPattern(p.pattern);
                  setFlags(p.flags);
                }
              }}
            />
          </FieldRow>
          <FieldRow label="Replace">
            <Checkbox checked={replacing} onChange={setReplacing}>
              Preview
            </Checkbox>
            <TextInput
              mono
              className={styles.grow}
              aria-label="Replacement"
              placeholder={replacing ? "Empty deletes the matches; $1, $<name>, $& insert groups and the match" : "Optional: $1, $<name>, $& insert groups and the match"}
              value={replacement}
              onValueChange={(v) => {
                setReplacement(v);
                // Clearing the field ends the preview; previewing the deletion of the matches takes ticking Preview on purpose.
                setReplacing(v !== "");
              }}
            />
          </FieldRow>
          {pattern && (
            <FieldRow label="Code">
              {code ? (
                <>
                  <span className={styles.code}>
                    <code aria-label="Literal">{code.literal}</code>
                    <CopyIconButton label="as literal" value={code.literal} />
                  </span>
                  <span className={styles.code}>
                    <code aria-label="Constructor">{code.constructor}</code>
                    <CopyIconButton label="as new RegExp" value={code.constructor} />
                  </span>
                </>
              ) : (
                <span className={styles.note}>Fix the pattern to copy it as code.</span>
              )}
            </FieldRow>
          )}
        </FieldGrid>
        <IoLayout persistKey="regex">
          <Pane label="Test string" title="Test string" actions={<ClearButton onClear={() => setText("")} disabled={!text} />}>
            <PaneTextarea aria-label="Test string text" placeholder="Text to search" value={text} onChange={(e) => setText(e.target.value)} />
          </Pane>
          <Pane label="Matches" title={result ? `${count}${result.truncated ? "+" : ""} match${count === 1 ? "" : "es"}` : "Matches"}>
            {state.status === "error" && request ? (
              <PaneError message={errorMessage} />
            ) : result ? (
              <div className={styles.results}>
                {result.replaced !== null && (
                  <section className={styles.section} aria-label="Replaced">
                    <h2 className={styles.sectionTitle}>
                      Replaced <CopyIconButton label="replaced text" value={result.replaced} />
                    </h2>
                    <pre className={styles.text}>{result.replaced}</pre>
                  </section>
                )}
                <section className={styles.section} aria-label="Highlighted">
                  <h2 className={styles.sectionTitle}>Highlighted</h2>
                  {result.text.length > MAX_HIGHLIGHT_CHARS ? (
                    <p className={styles.note}>Text is too long to highlight; see the list below.</p>
                  ) : (
                    <>
                      {result.truncated && <p className={styles.truncatedNote}>Only the first {MAX_MATCHES} matches are highlighted.</p>}
                      <Highlighted text={result.text} matches={result.matches} />
                    </>
                  )}
                </section>
                {count > 0 && (
                  <section className={styles.section} aria-label="Match list">
                    <h2 className={styles.sectionTitle}>
                      {result.truncated ? `First ${MAX_MATCHES} matches` : "All matches"}
                    </h2>
                    <ol className={styles.list}>
                      {result.matches.map((m, i) => (
                        <MatchItem key={i} index={i} match={m} />
                      ))}
                    </ol>
                  </section>
                )}
              </div>
            ) : (
              <p className={styles.empty}>{request ? "Matching…" : "Write a pattern to see matches."}</p>
            )}
          </Pane>
        </IoLayout>
      </ToolBody>
      <StatusBar>
        {!request && <span>Waiting for a pattern</span>}
        {request && state.status !== "error" && !result && <span>Matching…</span>}
        {request && state.status === "error" &&<StatusText tone="error">● {state.error.code === "timeout" ? "Too slow" : "Invalid pattern"}</StatusText>}
        {result && (count ? <StatusText tone="ok">● {count}{result.truncated ? "+" : ""} match{count === 1 ? "" : "es"}</StatusText> : <span>No match</span>)}
        <span>JavaScript (ECMAScript) syntax</span>
      </StatusBar>
    </>
  );
}

function Highlighted({ text, matches }: { text: string; matches: Match[] }) {
  return (
    <pre className={styles.text} aria-label="Highlighted text">
      {segments(text, matches).map((s, i) =>
        s.match === undefined ? (
          s.text
        ) : s.text === "" ? (
          <span key={i} className={styles.empty0} title={`Empty match at ${matches[s.match].index}`} />
        ) : (
          <mark key={i} className={s.match % 2 ? styles.markOdd : styles.mark} title={`Match ${s.match + 1}`}>
            <MatchParts text={text} match={matches[s.match]} />
          </mark>
        ),
      )}
    </pre>
  );
}

const GROUP_COLORS = [styles.g1, styles.g2, styles.g3, styles.g4];
/** Group n keeps its color everywhere: in the highlight and on its labels in the list. */
const groupColor = (n: number) => GROUP_COLORS[(n - 1) % GROUP_COLORS.length];

/** "$1 <year>": the group's number, plus its name when it has one. */
function groupLabel(match: Match, n: number) {
  const names = match.groups.filter((g) => g.number === n && g.name !== String(n)).map((g) => ` <${g.name}>`);
  return `$${n}${names.join("")}`;
}

/** The match's text with each group colored by its innermost group; the tooltip names them all, outermost first. */
function MatchParts({ text, match }: { text: string; match: Match }) {
  return groupParts(text, match).map((p, i) =>
    p.groups.length === 0 ? (
      p.text
    ) : (
      <span key={i} className={`${styles.groupPart} ${groupColor(p.groups.at(-1)!)}`} title={p.groups.map((n) => groupLabel(match, n)).join(" › ")}>
        {p.text}
      </span>
    ),
  );
}

function MatchItem({ index, match }: { index: number; match: Match }) {
  return (
    <li className={styles.item}>
      <div className={styles.itemHead}>
        <span className={styles.itemNo}>{index + 1}</span>
        <code className={styles.itemText}>{match.text === "" ? "(empty)" : match.text}</code>
        <span className={styles.range}>
          {match.index}–{match.end}
        </span>
        <CopyIconButton label={`match ${index + 1}`} value={match.text} />
      </div>
      {match.groups.length > 0 && (
        <dl className={styles.groups}>
          {match.groups.map((g) => (
            <div key={g.name} className={`${styles.group} ${groupColor(g.number)}`}>
              <dt>{/^\d+$/.test(g.name) ? `$${g.name}` : `<${g.name}>`}</dt>
              <dd>{g.value === undefined ? <span className={styles.unset}>not matched</span> : <code>{g.value}</code>}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}
