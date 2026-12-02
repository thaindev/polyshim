import { ChevronRight, Eraser, FileText, List, Plus, TriangleAlert, X } from "lucide-react";
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useId, useState } from "react";
import { Button, Checkbox, Segmented, Select, TextArea, TextInput } from "../../shared/ui";
import { CodeEditor } from "../../shared/ui/code/CodeEditor";
import { GrowField, useAutoHeight } from "../../shared/ui/GrowField";
import { KeyValueList } from "../../shared/ui/KeyValueList";
import { type AuthType, authOf, switchAuth, withAuth } from "./model/auth";
import { bearerJwt } from "./model/details";
import {
  BODY_TYPES,
  METHODS,
  bodyType,
  cookieHeader,
  cookiePairs,
  editableHeaders,
  formFields,
  fromBulk,
  isBrowserHeader,
  queryOf,
  removeBrowserHeaders,
  toBulk,
  withBodyText,
  withBodyType,
  withFormFields,
  withHeaders,
  withQuery,
} from "./model/edit";
import type { CurlRequest, Header } from "./model/parse";
import styles from "./Curl.module.css";

interface Pair {
  key: string;
  value: string;
}

export type FormTab = "params" | "headers" | "body" | "auth" | "options";

const AUTH_TYPES = [
  { value: "none", label: "None" },
  { value: "bearer", label: "Bearer" },
  { value: "basic", label: "Basic" },
] as const satisfies readonly { value: AuthType; label: string }[];

const AUTH_LABEL: Record<AuthType, string> = {
  none: "",
  bearer: "Bearer",
  basic: "Basic",
  custom: "Custom",
};

/**
 * The parsed request as a form: method and URL on top, the rest in tabs (as in
 * Postman, Insomnia, HTTPie) so the body and auth are one click away however
 * many headers there are. Every change is passed up whole.
 */
export function RequestForm(props: {
  request: CurlRequest;
  onChange: (r: CurlRequest) => void;
  tab: FormTab;
  onTab: (tab: FormTab) => void;
  /** Bumped when the request is replaced from outside (undo): fields keeping their own text read it again. */
  revision: number;
}) {
  const { request: r, onChange } = props;
  const set = (patch: Partial<CurlRequest>) => onChange({ ...r, ...patch });
  const methods = METHODS.includes(r.method as (typeof METHODS)[number]) ? METHODS : [...METHODS, r.method];
  const type = bodyType(r);
  const auth = authOf(r);
  const options = [r.insecure && "-k", r.followRedirects && "-L", r.timeout && `-m ${r.timeout}`].filter(Boolean).join(" ");
  const tabs: { value: FormTab; label: string; hint: string }[] = [
    { value: "params", label: "Params", hint: count(queryOf(r).length) },
    {
      value: "headers",
      label: "Headers",
      hint: count(editableHeaders(r).length),
    },
    {
      value: "body",
      label: "Body",
      hint: type === "none" ? "" : type === "multipart" ? "Multipart" : BODY_TYPES.find((t) => t.value === type)!.label,
    },
    { value: "auth", label: "Auth", hint: AUTH_LABEL[auth.type] },
    { value: "options", label: "Options", hint: options },
  ];

  return (
    <div className={styles.form}>
      <div className={styles.formHead}>
        {r.warnings.length > 0 && (
          <ul className={styles.warnings} aria-label="Notes">
            {r.warnings.map((w) => (
              <li key={w}>
                <TriangleAlert size={13} aria-hidden /> {w}
              </li>
            ))}
          </ul>
        )}
        <div className={styles.target}>
          <Select label="Method" options={methods.map((m) => ({ value: m, label: m }))} value={r.method} onChange={(method) => set({ method })} />
          <GrowField clamp maxLines={6} label="URL" placeholder="https://…" value={r.url} onChange={(url) => set({ url })} />
        </div>
      </div>
      <Tabs label="Request parts" tabs={tabs} value={props.tab} onChange={props.onTab}>
        {props.tab === "params" && <ParamsTab r={r} onChange={onChange} revision={props.revision} />}
        {props.tab === "headers" && <HeadersTab r={r} onChange={onChange} revision={props.revision} />}
        {props.tab === "body" && <BodyTab r={r} onChange={onChange} />}
        {props.tab === "auth" && <AuthTab r={r} onChange={onChange} />}
        {props.tab === "options" && <OptionsTab key={props.revision} r={r} onChange={onChange} />}
      </Tabs>
    </div>
  );
}

const count = (n: number) => (n > 0 ? String(n) : "");

interface TabProps {
  revision?: number;
  r: CurlRequest;
  onChange: (r: CurlRequest) => void;
}

function OptionsTab({ r, onChange }: TabProps) {
  // The typed text: "2." or "" must stay as typed while the number is read from it.
  const [timeout, setTimeoutText] = useState(r.timeout ? String(r.timeout) : "");
  const seconds = Number(timeout);
  const valid = timeout.trim() === "" || (Number.isFinite(seconds) && seconds > 0);
  return (
    <>
      <div className={styles.checks}>
        <Checkbox checked={r.insecure} onChange={(insecure) => onChange({ ...r, insecure })}>
          Skip TLS certificate checks (-k)
        </Checkbox>
        <Checkbox checked={r.followRedirects} onChange={(followRedirects) => onChange({ ...r, followRedirects })}>
          Follow redirects (-L)
        </Checkbox>
      </div>
      <p className={styles.sub}>Without -L, a redirect is returned as it is (3xx), not followed; the code does the same.</p>
      <label className={styles.timeout}>
        <span>Timeout (--max-time)</span>
        <TextInput
          mono
          inputMode="decimal"
          aria-label="Timeout (--max-time)"
          placeholder="none"
          aria-invalid={!valid || undefined}
          value={timeout}
          onValueChange={(text) => {
            setTimeoutText(text);
            const n = Number(text);
            if (text.trim() === "") onChange({ ...r, timeout: null });
            else if (Number.isFinite(n) && n > 0) onChange({ ...r, timeout: n });
          }}
        />
        <span>seconds</span>
      </label>
      {!valid && <p className={styles.sub}>A number of seconds above 0, e.g. 30 or 2.5.</p>}
    </>
  );
}

function ParamsTab({ r, onChange, revision }: TabProps) {
  const [bulk, setBulk] = useState(false);
  const pairs = queryOf(r);
  if (bulk) {
    return (
      <>
        <BulkEditor
          key={revision}
          label="Query parameters as text"
          initial={toBulk(pairs.map((p) => ({ name: p.key, value: p.value })))}
          placeholder={"page: 2\nsort: name"}
          onChange={(text) =>
            onChange(
              withQuery(
                r,
                fromBulk(text).flatMap((p) => (p.disabled ? [] : [{ key: p.name, value: p.value }])),
              ),
            )
          }
        />
        <p className={styles.sub}>One parameter a line, as name: value.</p>
        <div className={styles.actions}>
          <BulkToggle bulk onClick={() => setBulk(false)} />
        </div>
      </>
    );
  }
  return (
    <>
      <PairRows label="Query" pairs={pairs} onChange={(query) => onChange(withQuery(r, query))} />
      {pairs.length === 0 && <p className={styles.sub}>No query parameters.</p>}
      <div className={styles.actions}>
        <AddButton label="Add query" onClick={() => onChange(withQuery(r, [...pairs, { key: "", value: "" }]))}>
          Add parameter
        </AddButton>
        <BulkToggle bulk={false} onClick={() => setBulk(true)} />
      </div>
    </>
  );
}

/** Switches a list between rows and one text box ("Bulk edit", as in Postman and Hoppscotch). */
function BulkToggle({ bulk, onClick }: { bulk: boolean; onClick: () => void }) {
  return (
    <Button onClick={onClick} title={bulk ? "Back to one row per item" : "Edit all as text, one name: value a line"}>
      {bulk ? <List size={12} aria-hidden /> : <FileText size={12} aria-hidden />} {bulk ? "Edit as list" : "Bulk edit"}
    </Button>
  );
}

/**
 * The text of a list being bulk-edited. It keeps what is typed (a line without
 * its colon yet, blank lines) and passes each change up; it is read from the
 * request again only when bulk edit is opened.
 */
function BulkEditor(props: { label: string; initial: string; placeholder: string; onChange: (text: string) => void }) {
  const [text, setText] = useState(props.initial);
  const { ref } = useAutoHeight(text);
  return (
    <TextArea
      ref={ref}
      mono
      rows={4}
      className={styles.bulk}
      aria-label={props.label}
      placeholder={props.placeholder}
      value={text}
      autoFocus
      onValueChange={(t) => {
        setText(t);
        props.onChange(t);
      }}
    />
  );
}

/** From this many, browser headers fold into their own group (a "Copy as cURL" has ~10). */
const GROUP_BROWSER = 3;

/** Suggested while typing a header name. */
const HEADER_NAMES = [
  "Accept",
  "Accept-Encoding",
  "Accept-Language",
  "Authorization",
  "Cache-Control",
  "Content-Type",
  "Cookie",
  "If-Match",
  "If-Modified-Since",
  "If-None-Match",
  "Origin",
  "Referer",
  "User-Agent",
  "X-Api-Key",
  "X-Correlation-Id",
  "X-Forwarded-For",
  "X-Request-Id",
  "X-Requested-With",
];

/** Suggested values for headers that take a few well-known ones. */
const HEADER_VALUES: Record<string, string[]> = {
  "content-type": ["application/json", "application/x-www-form-urlencoded", "multipart/form-data", "text/plain", "application/xml", "application/octet-stream"],
  accept: ["application/json", "*/*", "text/html", "text/plain", "application/xml"],
  "cache-control": ["no-cache", "no-store", "max-age=0"],
};

function HeadersTab({ r, onChange, revision }: TabProps) {
  const [open, setOpen] = useState(false);
  // Here rather than in the row: a row is keyed by position, and removing one above must not fold the cookies.
  const [cookiesOpen, setCookiesOpen] = useState(false);
  const [bulk, setBulk] = useState(false);
  const lists = useId();
  const headers = editableHeaders(r);
  const implied = r.headers.filter((h) => h.implied);
  const rows = headers.map((h, i) => ({ h, i }));
  const browser = rows.filter(({ h }) => isBrowserHeader(h.name));
  const grouped = browser.length >= GROUP_BROWSER;
  const main = grouped ? rows.filter(({ h }) => !isBrowserHeader(h.name)) : rows;
  const write = (next: Header[]) => onChange(withHeaders(r, next));
  const set = (i: number, patch: Partial<Header>) => write(headers.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  const row = ({ h, i }: { h: Header; i: number }) => (
    <HeaderRow key={i} n={i + 1} header={h} lists={lists} cookiesOpen={cookiesOpen} onCookiesOpen={setCookiesOpen} onChange={(patch) => set(i, patch)} onRemove={() => write(headers.filter((_, j) => j !== i))} />
  );
  const remove = browser.length > 0 && (
    <Button onClick={() => onChange(removeBrowserHeaders(r))} title="sec-ch-ua, sec-fetch-*, user-agent, accept-language, origin, referer… (keeps cookies and auth)">
      <Eraser size={12} aria-hidden /> Remove {browser.length} browser header
      {browser.length === 1 ? "" : "s"}
    </Button>
  );
  const browserOn = browser.filter(({ h }) => !h.disabled).length;
  const switchBrowser = (on: boolean) => write(headers.map((h) => (isBrowserHeader(h.name) ? { ...h, disabled: !on || undefined } : h)));

  const addedByCurl = implied.length > 0 && (
    <KeyValueList
      label="Headers added by curl"
      items={implied.map((h) => ({
        label: h.name,
        value: h.value,
        copy: false,
        badge: <span className={styles.implied}>added by curl</span>,
      }))}
    />
  );

  if (bulk) {
    return (
      <>
        <BulkEditor key={revision} label="Headers as text" initial={toBulk(headers)} placeholder={"Accept: application/json\n# X-Off: not sent"} onChange={(text) => write(fromBulk(text))} />
        <p className={styles.sub}>One header a line, as name: value. A line starting with # is kept but not sent. Headers copied from DevTools can be pasted as they are.</p>
        <div className={styles.actions}>
          <BulkToggle bulk onClick={() => setBulk(false)} />
        </div>
        {addedByCurl}
      </>
    );
  }

  return (
    <>
      <datalist id={`${lists}-names`}>
        {HEADER_NAMES.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {Object.entries(HEADER_VALUES).map(([name, values]) => (
        <datalist key={name} id={`${lists}-${name}`}>
          {values.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      ))}
      {main.map(row)}
      {headers.length === 0 && <p className={styles.sub}>No headers.</p>}
      <div className={styles.actions}>
        <AddButton label="Add header" onClick={() => write([...headers, { name: "", value: "" }])}>
          Add header
        </AddButton>
        <BulkToggle bulk={false} onClick={() => setBulk(true)} />
        {!grouped && remove}
      </div>
      {grouped && (
        <div className={styles.group}>
          <div className={styles.groupHead}>
            <button type="button" className={styles.disclosure} aria-expanded={open} onClick={() => setOpen(!open)}>
              <ChevronRight size={13} aria-hidden className={styles.chevron} />
              Browser headers
              <span className={styles.tabHint}>{browserOn === browser.length ? browser.length : `${browserOn} of ${browser.length} sent`}</span>
            </button>
            <Button onClick={() => switchBrowser(browserOn === 0)} title="Keep them in the list, but don't send them">
              {browserOn === 0 ? "Turn all on" : "Turn all off"}
            </Button>
            {remove}
          </div>
          {open && browser.map(row)}
        </div>
      )}
      {addedByCurl}
    </>
  );
}

/** A header: a switch to send it or not, its name and value, and remove. */
function HeaderRow(props: {
  n: number;
  header: Header;
  lists: string;
  cookiesOpen: boolean;
  onCookiesOpen: (open: boolean) => void;
  onChange: (patch: Partial<Header>) => void;
  onRemove: () => void;
}) {
  const { n, header: h, onChange, onRemove } = props;
  const name = h.name || `header ${n}`;
  // Headers with a few well-known values get a one-line field that suggests them.
  const suggest = h.name.toLowerCase() in HEADER_VALUES && !h.value.includes("\n");
  return (
    <>
      <div className={styles.headerRow} data-off={h.disabled || undefined}>
        <input
          type="checkbox"
          className={styles.switch}
          aria-label={`Send ${name}`}
          title={h.disabled ? "Not sent: tick to send" : "Sent: untick to keep it here without sending it"}
          checked={!h.disabled}
          onChange={(e) => onChange({ disabled: !e.target.checked || undefined })}
        />
        <TextInput mono list={`${props.lists}-names`} aria-label={`Header name ${n}`} placeholder="name" value={h.name} onValueChange={(name) => onChange({ name })} />
        {suggest ? (
          <TextInput
            mono
            list={`${props.lists}-${h.name.toLowerCase()}`}
            aria-label={`Header value ${n}`}
            placeholder="value"
            value={h.value}
            onValueChange={(value) => onChange({ value })}
          />
        ) : (
          <GrowField clamp label={`Header value ${n}`} placeholder="value" value={h.value} onChange={(value) => onChange({ value })} />
        )}
        <button type="button" className={styles.iconButton} title={`Remove ${name}`} aria-label={`Remove ${h.name || "header"}`} onClick={onRemove}>
          <X size={13} />
        </button>
      </div>
      {h.name.toLowerCase() === "cookie" && <CookieRows open={props.cookiesOpen} onOpen={props.onCookiesOpen} value={h.value} onChange={(value) => onChange({ value })} />}
    </>
  );
}

/** The cookies in a Cookie header, one row each (folded until opened: a browser's can be many). */
function CookieRows({ open, onOpen: setOpen, value, onChange }: { open: boolean; onOpen: (open: boolean) => void; value: string; onChange: (value: string) => void }) {
  const pairs = cookiePairs(value);
  const write = (next: Pair[]) => onChange(cookieHeader(next));
  return (
    <div className={styles.cookies}>
      <button type="button" className={styles.disclosure} aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={13} aria-hidden className={styles.chevron} />
        Cookies
        <span className={styles.tabHint}>{pairs.length}</span>
      </button>
      {open && (
        <>
          <PairRows label="Cookie" pairs={pairs} onChange={write} />
          <AddButton label="Add cookie" onClick={() => write([...pairs, { key: "", value: "" }])}>
            Add cookie
          </AddButton>
        </>
      )}
    </div>
  );
}

function BodyTab({ r, onChange }: TabProps) {
  const type = bodyType(r);
  const jsonBody = type === "json" && r.body?.kind === "raw" ? formattedJson(r.body.text) : null;
  return (
    <>
      {type === "multipart" ? (
        <span className={styles.implied}>multipart/form-data (-F)</span>
      ) : (
        <div>
          <Segmented label="Body type" options={BODY_TYPES} value={type} onChange={(t) => onChange(withBodyType(r, t))} />
        </div>
      )}
      {r.body?.kind === "multipart" && (
        <>
          <KeyValueList
            label="Form fields"
            items={r.body.parts.map((p) => ({
              label: p.name,
              value: p.file ? `file ${p.value}` : p.value,
              ...(p.type && {
                badge: <span className={styles.implied}>{p.type}</span>,
              }),
              copy: !p.file,
            }))}
          />
          <p className={styles.sub}>Multipart fields are edited in the command (-F).</p>
        </>
      )}
      {type === "none" && <p className={styles.sub}>No body. Pick a type to add one (a GET becomes a POST).</p>}
      {type === "form" && (
        <>
          <PairRows label="Field" pairs={formFields(r)} onChange={(fields) => onChange(withFormFields(r, fields))} />
          <AddButton label="Add field" onClick={() => onChange(withFormFields(r, [...formFields(r), { key: "", value: "" }]))}>
            Add field
          </AddButton>
        </>
      )}
      {(type === "json" || type === "text") && r.body?.kind === "raw" && (
        <>
          <div className={styles.body}>
            <CodeEditor
              key={type}
              label="Request body"
              value={r.body.text}
              onChange={(text) => onChange({ ...r, body: { kind: "raw", text } })}
              placeholder={type === "json" ? '{ "key": "value" }' : "Body text"}
              language={type === "json" ? "json" : "text"}
              gutters={false}
            />
          </div>
          {jsonBody && jsonBody !== r.body.text && (
            <div>
              <Button onClick={() => onChange(withBodyText(r, jsonBody))} title="Indent the JSON (same data, more readable)">
                Format JSON
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function AuthTab({ r, onChange }: TabProps) {
  const auth = authOf(r);
  const jwt = bearerJwt(r);
  const types = auth.type === "custom" ? [...AUTH_TYPES, { value: "custom" as const, label: "Custom" }] : AUTH_TYPES;
  return (
    <>
      <div>
        <Segmented label="Auth type" options={types} value={auth.type} onChange={(t) => t !== "custom" && onChange(switchAuth(r, t))} />
      </div>
      {auth.type === "none" && <p className={styles.sub}>No authentication. Pick a type to add one.</p>}
      {auth.type === "bearer" && (
        <>
          <GrowField label="Token" placeholder="token" value={auth.token} onChange={(token) => onChange(withAuth(r, { type: "bearer", token }))} />
          <p className={styles.sub}>Sent as the Authorization: Bearer header.</p>
          {jwt && (
            <>
              <p className={styles.subTitle}>JWT payload</p>
              <CodeEditor label="JWT payload" value={jwt.payload} gutters={false} />
              <p className={styles.subTitle}>JWT header</p>
              <CodeEditor label="JWT header" value={jwt.header} gutters={false} />
            </>
          )}
        </>
      )}
      {auth.type === "basic" && (
        <>
          <div className={styles.credentials}>
            <TextInput mono aria-label="User" placeholder="user" value={auth.user} onValueChange={(user) => onChange(withAuth(r, { ...auth, user }))} />
            <TextInput mono aria-label="Password" placeholder="password" value={auth.password} onValueChange={(password) => onChange(withAuth(r, { ...auth, password }))} />
          </div>
          <p className={styles.sub}>Sent as curl -u user:password (an Authorization: Basic header).</p>
        </>
      )}
      {auth.type === "custom" && (
        <>
          <GrowField label="Authorization" placeholder="Scheme credentials" value={auth.value} onChange={(value) => onChange(withAuth(r, { type: "custom", value }))} />
          <p className={styles.sub}>The Authorization header as written. Pick Bearer or Basic to replace it.</p>
        </>
      )}
    </>
  );
}

/** Indented JSON for a body that is JSON and survives JSON.parse unchanged; null otherwise. */
function formattedJson(text: string): string | null {
  if (!/^\s*[[{]/.test(text) || /\d{16}/.test(text)) return null;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}

/** A tab strip with a short hint per tab (a count, the body type); arrow keys move between tabs. */
function Tabs(props: { label: string; tabs: { value: FormTab; label: string; hint: string }[]; value: FormTab; onChange: (tab: FormTab) => void; children: ReactNode }) {
  const id = useId();
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = props.tabs.findIndex((t) => t.value === props.value);
    const next = props.tabs[(i + step + props.tabs.length) % props.tabs.length].value;
    props.onChange(next);
    document.getElementById(`${id}-${next}`)?.focus();
  };
  return (
    <>
      <div role="tablist" aria-label={props.label} className={styles.tabs} onKeyDown={onKeyDown}>
        {props.tabs.map((t) => {
          const selected = t.value === props.value;
          return (
            <button
              key={t.value}
              id={`${id}-${t.value}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${id}-panel`}
              tabIndex={selected ? 0 : -1}
              className={styles.tab}
              onClick={() => props.onChange(t.value)}
            >
              {t.label}
              {t.hint && " "}
              {t.hint && <span className={styles.tabHint}>{t.hint}</span>}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${props.value}`} className={styles.details}>
        {props.children}
      </div>
    </>
  );
}

/** Name / value rows with a remove button each. */
function PairRows({ label, pairs, onChange }: { label: string; pairs: Pair[]; onChange: (pairs: Pair[]) => void }) {
  const set = (i: number, patch: Partial<Pair>) => onChange(pairs.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  return pairs.map((p, i) => (
    <div key={i} className={styles.pair}>
      <TextInput mono aria-label={`${label} name ${i + 1}`} placeholder="name" value={p.key} onValueChange={(key) => set(i, { key })} />
      <GrowField clamp label={`${label} value ${i + 1}`} placeholder="value" value={p.value} onChange={(value) => set(i, { value })} />
      <button
        type="button"
        className={styles.iconButton}
        title={`Remove ${p.key || label.toLowerCase()}`}
        aria-label={`Remove ${p.key || label.toLowerCase()}`}
        onClick={() => onChange(pairs.filter((_, j) => j !== i))}
      >
        <X size={13} />
      </button>
    </div>
  ));
}

function AddButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <div>
      <Button onClick={onClick} aria-label={label}>
        <Plus size={12} aria-hidden /> {children}
      </Button>
    </div>
  );
}
