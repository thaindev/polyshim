import { ArrowLeft, ArrowUpRight, Check, ChevronRight, CornerDownRight, FileText, List, Plus, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { sendToTool, useReceive } from "../../shared/lib/handoff";
import { fromBulk, toBulk } from "../../shared/lib/bulk";
import { Banner, Button, CopyIconButton, SearchField, TextArea, TextInput, ToolHeader } from "../../shared/ui";
import { ClearButton, SaveToNotesButton } from "../../shared/ui/IoPanes";
import { GrowField, useAutoHeight } from "../../shared/ui/GrowField";
import { FieldGrid, FieldRow, StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { META } from "./meta";
import { type Param, type ParsedUrl, type PartErrors, type UrlParts, buildUrl, isNestedUrl, parseUrl, partsOf, sameParams, sameParts, withParts } from "./model/url";
import { type ValueHint, describeValue } from "./model/values";
import styles from "./Url.module.css";

interface Edits {
  /** The parsed URL these edits start from; a new URL resets them. */
  href: string | null;
  query: Param[];
  hash: Param[] | null;
  parts: UrlParts | null;
}

export default function UrlView() {
  const [input, setInput] = useState("");
  // URLs opened from a parameter (redirect_uri …), to go back to.
  const [trail, setTrail] = useState<string[]>([]);
  const result = parseUrl(input);
  // Grows with the URL, up to a few lines: a very long one scrolls instead of pushing the rest away.
  const { ref: inputRef } = useAutoHeight(input, false, 6);
  const openNested = (nested: string) => {
    setTrail([...trail, input]);
    setInput(nested);
  };
  const back = () => {
    setInput(trail[trail.length - 1]);
    setTrail(trail.slice(0, -1));
  };
  // Sent from another tool (Notes): a new URL to read; Back returns to the one here.
  useReceive("url", (text) => {
    if (text === input) return;
    if (input.trim()) setTrail([...trail, input]);
    setInput(text);
  });
  const url = result?.ok ? result.url : null;

  // Editable copies of the parameters, reset whenever a different URL is parsed.
  // Editable copies of the parts and parameters, reset whenever a different URL is parsed.
  const [edits, setEdits] = useState<Edits>({ href: null, query: [], hash: null, parts: null });
  let { query, hash, parts } = edits;
  if ((url?.href ?? null) !== edits.href) {
    query = url?.query ?? [];
    hash = url?.hashParams ?? null;
    parts = url ? partsOf(url) : null;
    setEdits({ href: url?.href ?? null, query, hash, parts });
  }
  const initialParts = url ? partsOf(url) : null;
  const rebuilt = url && parts && initialParts ? withParts(url.href, initialParts, parts) : null;
  const edited = !!url && (!sameParams(query, url.query) || !sameParams(hash, url.hashParams) || (!!parts && !!initialParts && !sameParts(parts, initialParts)));
  const output = url && rebuilt ? (edited ? buildUrl(rebuilt.href, query, hash) : url.href) : "";
  const reset = () => url && setEdits({ href: url.href, query: url.query, hash: url.hashParams, parts: partsOf(url) });

  return (
    <>
      <ToolHeader title={META.title} description={META.description} />
      <ToolBody>
        <FieldGrid>
          <FieldRow label="URL">
            <TextArea
              ref={inputRef}
              mono
              rows={1}
              className={styles.input}
              aria-label="URL to parse"
              placeholder="https://example.com/login?next=https%3A%2F%2Fapp.example.com%2Fhome&lang=vi"
              value={input}
              onValueChange={setInput}
            />
            <SaveToNotesButton text={input.trim()} />
            <ClearButton
              onClear={() => {
                setInput("");
                setTrail([]);
              }}
              disabled={!input}
            />
          </FieldRow>
        </FieldGrid>

        {trail.length > 0 && (
          <div>
            <Button onClick={back} title={trail[trail.length - 1]}>
              <ArrowLeft size={12} aria-hidden /> Back to {hostOf(trail[trail.length - 1])}
            </Button>
          </div>
        )}
        {result && !result.ok && <Banner tone="error">{result.error}</Banner>}
        {url && (
          <>
            {url.assumedScheme && <p className={styles.note}>No scheme in the input, so https:// was assumed.</p>}
            {/* Only once parameters are edited: before that it would repeat the input. */}
            {edited && (
              <section className={`${styles.card} ${styles.edited}`} aria-label="Result URL">
                <div className={styles.cardHead}>
                  <h2 className={styles.cardTitle}>Rebuilt URL</h2>
                  <Button onClick={reset}>
                    <RotateCcw size={12} aria-hidden /> Reset
                  </Button>
                </div>
                <div className={styles.value}>
                  <code>{output}</code>
                  <CopyIconButton label="URL" value={output} />
                  <SaveToNotesButton text={output} />
                </div>
              </section>
            )}
            {/* One column, so the layout never jumps as parameters come and go, and long values get the full width. */}
            <Parts
              url={url}
              origin={originOf(output) ?? url.origin}
              parts={parts ?? partsOf(url)}
              errors={rebuilt?.errors ?? {}}
              onChange={(patch) => setEdits({ ...edits, href: url.href, query, hash, parts: { ...(parts ?? partsOf(url)), ...patch } })}
            />
            <ParamTable
              key={`q:${url.href}`}
              title="Query parameters"
              prefix="Query"
              params={query}
              onChange={(q) => setEdits({ ...edits, href: url.href, query: q, hash, parts })}
              onParse={openNested}
            />
            {hash && (
              <ParamTable
                key={`f:${url.href}`}
                title="Fragment parameters"
                prefix="Fragment"
                params={hash}
                onChange={(h) => setEdits({ ...edits, href: url.href, query, hash: h, parts })}
                onParse={openNested}
              />
            )}
          </>
        )}
      </ToolBody>
      <StatusBar>
        {!result && <span>Waiting for a URL</span>}
        {result && !result.ok && <StatusText tone="error">● Invalid URL</StatusText>}
        {url && (
          <span>
            {query.length} query parameter{query.length === 1 ? "" : "s"}
            {hash ? ` · ${hash.length} in the fragment` : ""}
          </span>
        )}
        {edited && <StatusText tone="ok">● Edited</StatusText>}
      </StatusBar>
    </>
  );
}

function hostOf(text: string): string {
  const r = parseUrl(text);
  return r?.ok ? r.url.hostname || r.url.protocol : "the previous URL";
}

function originOf(href: string): string | null {
  try {
    const origin = new URL(href).origin;
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

const PART_ROWS: { key: keyof UrlParts; label: string; placeholder: string }[] = [
  { key: "protocol", label: "Protocol", placeholder: "https" },
  { key: "hostname", label: "Host", placeholder: "example.com" },
  { key: "port", label: "Port", placeholder: "default" },
  { key: "path", label: "Path", placeholder: "/" },
  { key: "fragment", label: "Fragment", placeholder: "none" },
  { key: "username", label: "Username", placeholder: "none" },
  { key: "password", label: "Password", placeholder: "none" },
];

/** The parts, each editable (the origin follows them); a part the URL can't take says why under it. */
function Parts(props: { url: ParsedUrl; origin: string; parts: UrlParts; errors: PartErrors; onChange: (patch: Partial<UrlParts>) => void }) {
  const { url, parts, errors } = props;
  // Credentials only when the URL has them (rare, and best not invited); the fragment's parameters have their own table.
  // Of the path as edited: the chips follow the field.
  const segments = parts.path.split("/").filter(Boolean);
  const rows = PART_ROWS.filter(({ key }) => (key === "username" || key === "password" ? url.username || url.password : key === "fragment" ? !url.hashParams : true));
  return (
    <section className={styles.card} aria-label="Parts">
      <h2 className={styles.cardTitle}>Parts</h2>
      <div className={styles.parts}>
        {props.origin && (
          <div className={styles.part}>
            <span className={styles.partLabel}>Origin</span>
            <code className={styles.origin}>{props.origin}</code>
            <CopyIconButton label="Origin" value={props.origin} />
          </div>
        )}
        {rows.map(({ key, label, placeholder }) => (
          <div key={key} className={styles.part}>
            <span className={styles.partLabel}>{label}</span>
            <TextInput mono aria-label={label} aria-invalid={!!errors[key] || undefined} placeholder={placeholder} value={parts[key]} onValueChange={(value) => props.onChange({ [key]: value })} />
            <CopyIconButton label={label} value={parts[key]} />
            {errors[key] && <p className={styles.partError}>{errors[key]}</p>}
          </div>
        ))}
      </div>
      {segments.length > 1 && (
        <ol className={styles.segments} aria-label="Path segments">
          {segments.map((s, i) => (
            <li key={i}>
              <SegmentChip index={i + 1} value={s} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** A numbered path segment; clicking copies it. */
function SegmentChip({ index, value }: { index: number; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  return (
    <button
      type="button"
      className={`${styles.segment} ${copied ? styles.copiedSegment : ""}`}
      title={copied ? "Copied" : "Copy segment"}
      aria-label={`Copy segment ${index}: ${value}`}
      onClick={() => void copy()}
    >
      <span className={styles.segmentIndex}>{copied ? <Check size={11} aria-hidden /> : index}</span>
      <code>{value}</code>
    </button>
  );
}

function ParamTable(props: {
  title: string;
  /** Distinguishes field labels between tables, e.g. "Query value 2". */
  prefix: string;
  params: Param[];
  onChange: (params: Param[]) => void;
  /** Opens a nested URL (e.g. redirect_uri) in the parser. */
  onParse: (url: string) => void;
}) {
  const { title, prefix, params, onChange, onParse } = props;
  const [filter, setFilter] = useState("");
  const [bulk, setBulk] = useState<string | null>(null);
  // An edited value is the user's own: its % escapes no longer matter.
  const set = (i: number, patch: Partial<Param>) => onChange(params.map((p, j) => (j === i ? { key: p.key, value: p.value, ...patch } : p)));
  const now = Date.now();
  // Rows kept with their place in the full list: labels and edits go by it.
  const needle = filter.trim().toLowerCase();
  const shown = params.map((p, i) => ({ p, i })).filter(({ p }) => !needle || p.key.toLowerCase().includes(needle) || p.value.toLowerCase().includes(needle));
  return (
    <section className={styles.card} aria-label={title}>
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle}>
          {title} {params.length > 0 ? <span className={styles.count}>{params.length}</span> : <span className={styles.none}>None</span>}
        </h2>
        {bulk === null ? (
          <>
            <Button onClick={() => setBulk(toBulk(params.map((p) => ({ name: p.key, value: p.value }))))} title="Edit all as text, one name: value a line" aria-label={`Bulk edit ${title.toLowerCase()}`}>
              <FileText size={12} aria-hidden /> Bulk edit
            </Button>
            <Button onClick={() => onChange([...params, { key: "", value: "" }])} aria-label={`Add ${title.toLowerCase().replace(/s$/, "")}`}>
              <Plus size={12} aria-hidden /> Add
            </Button>
          </>
        ) : (
          <Button onClick={() => setBulk(null)}>
            <List size={12} aria-hidden /> Edit as list
          </Button>
        )}
      </div>
      {bulk !== null && <BulkText label={`${title} as text`} text={bulk} onChange={(text) => {
        setBulk(text);
        onChange(fromBulk(text).flatMap((row) => (row.disabled ? [] : [{ key: row.name, value: row.value }])));
      }} />}
      {bulk === null && params.length >= FILTER_FROM && (
        <div className={styles.filter}>
          <SearchField label={`Filter ${title.toLowerCase()}`} placeholder="Filter by name or value" value={filter} onValueChange={setFilter} />
          {filter && <span className={styles.none}>{shown.length} of {params.length}</span>}
        </div>
      )}
      {bulk === null && params.length > 0 && (
        <div className={styles.params}>
          {shown.map(({ p, i }) => (
            <div key={i} className={styles.param}>
              <TextInput mono aria-label={`${prefix} name ${i + 1}`} placeholder="name" value={p.key} onValueChange={(key) => set(i, { key })} />
              <GrowField clamp label={`${prefix} value ${i + 1}`} placeholder="value" value={p.value} onChange={(value) => set(i, { value })} />
              {isNestedUrl(p.value) ? (
                <button type="button" className={styles.iconButton} title="Parse this URL" aria-label={`Parse ${p.key || "value"} as a URL`} onClick={() => onParse(p.value)}>
                  <CornerDownRight size={13} />
                </button>
              ) : (
                <CopyIconButton label={p.key || "value"} value={p.value} />
              )}
              <button type="button" className={styles.iconButton} title="Remove" aria-label={`Remove ${p.key || "parameter"}`} onClick={() => onChange(params.filter((_, j) => j !== i))}>
                <X size={13} />
              </button>
              {p.malformed && (
                <p className={styles.malformed}>
                  <TriangleAlert size={12} aria-hidden /> Written with a broken % escape: what's shown is a best guess.
                </p>
              )}
              <HintView label={p.key || `value ${i + 1}`} value={p.value} hint={describeValue(p.key, p.value, now)} />
            </div>
          ))}
          {shown.length === 0 && <p className={styles.none}>No parameter matches “{filter}”.</p>}
        </div>
      )}
    </section>
  );
}

const HINT_LABEL: Record<ValueHint["kind"], string> = { jwt: "JWT", time: "Time", duration: "Duration", json: "JSON", base64: "Base64" };

/** What a value holds, decoded under it: a time on one line, JSON or a JWT folded open on request. */
function HintView({ label, value, hint }: { label: string; value: string; hint: ValueHint | null }) {
  const [open, setOpen] = useState(false);
  if (!hint) return null;
  if (hint.kind === "time" || hint.kind === "duration") {
    return (
      <p className={styles.hint}>
        <span className={styles.hintKind}>{HINT_LABEL[hint.kind]}</span> {hint.text}
      </p>
    );
  }
  const kind = hint.kind === "base64" ? (hint.json ? "Base64 → JSON" : "Base64 → text") : HINT_LABEL[hint.kind];
  const summary = hint.kind === "jwt" && hint.expires ? `expires ${hint.expires}` : null;
  return (
    <div className={styles.hint}>
      <div className={styles.hintActions}>
        <button type="button" className={styles.hintToggle} aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} decoded ${label}`} onClick={() => setOpen(!open)}>
          <ChevronRight size={12} aria-hidden className={styles.chevron} />
          <span className={styles.hintKind}>{kind}</span>
          {summary && <span>{summary}</span>}
          <span>{open ? "Hide" : "Show decoded"}</span>
        </button>
        {/* Claims in full and the signature checked: the JWT tool. */}
        {hint.kind === "jwt" && (
          <button type="button" className={styles.hintToggle} onClick={() => sendToTool("jwt", value)}>
            <ArrowUpRight size={12} aria-hidden />
            <span>Open in JWT</span>
          </button>
        )}
      </div>
      {open && (
        <>
          {hint.kind === "jwt" ? (
            <>
              <pre className={styles.decoded} aria-label={`${label} payload`}>{hint.payload}</pre>
              <pre className={styles.decoded} aria-label={`${label} header`}>{hint.header}</pre>
            </>
          ) : (
            <pre className={styles.decoded} aria-label={`${label} decoded`}>{hint.text}</pre>
          )}
        </>
      )}
    </div>
  );
}

/** From this many parameters, a filter box shows (tracking URLs carry dozens). */
const FILTER_FROM = 8;

/** The list as text while bulk editing; it keeps what is typed and passes each change up. */
function BulkText({ label, text, onChange }: { label: string; text: string; onChange: (text: string) => void }) {
  const { ref } = useAutoHeight(text, false, 16);
  return (
    <>
      <TextArea ref={ref} mono rows={3} autoFocus className={styles.bulk} aria-label={label} placeholder={"page: 2\nsort: name"} value={text} onValueChange={onChange} />
      <p className={styles.bulkHint}>One parameter a line, as name: value. Values are written decoded; they are encoded in the URL.</p>
    </>
  );
}
