import { ClipboardPaste, Eye, EyeOff, Redo2, Undo2, WrapText } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useReceive } from "../../shared/lib/handoff";
import { Banner, Button, Segmented, Select, ToolHeader } from "../../shared/ui";
import { CodeEditor } from "../../shared/ui/code/CodeEditor";
import { ClearButton, CopyButton, IoLayout, Pane, PaneError, PaneTextarea, SaveToScratchButton } from "../../shared/ui/IoPanes";
import { StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { META } from "./meta";
import { TARGETS, type Target, generate } from "./model/codegen";
import { generateHidden, hideSecrets } from "./model/secrets";
import { keepDisabled, toCurl } from "./model/edit";
import { FORMAT_LABEL, formatOf, parseCommand } from "./model/input";
import { type CurlRequest, parseCurl, sent } from "./model/parse";
import { type FormTab, RequestForm } from "./RequestForm";
import { useUndo } from "./useUndo";
import styles from "./Curl.module.css";

interface Snapshot {
  input: string;
  request: CurlRequest | null;
  error: string | null;
}

const PLACEHOLDER = `curl -X POST 'https://api.example.com/users' \\
  -H 'Authorization: Bearer eyJhbGciOi…' \\
  -H 'Content-Type: application/json' \\
  -d '{"name":"Ann"}'

Paste a curl command, a fetch call or an Invoke-WebRequest, e.g. from your browser's DevTools: Network → right-click a request → Copy as cURL (or as fetch, as PowerShell).`;

/** Syntax colors for each output. */
const HIGHLIGHT = { fetch: "javascript", axios: "javascript", python: "python", csharp: "csharp", go: "go", powershell: "powershell", curl: "shell" } as const;

type View = "command" | "request";
const VIEWS = [
  { value: "command", label: "Command" },
  { value: "request", label: "Request" },
] as const satisfies readonly { value: View; label: string }[];

/** The language picked last time; most people always want the same one. */
const TARGET_KEY = "polyshim:curl:target";
/** Whether long code lines wrap. */
const WRAP_KEY = "polyshim:curl:wrap";
/** Whether the code reads tokens, cookies and keys from environment variables. */
const HIDE_KEY = "polyshim:curl:hide-secrets";

function loadPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Remembering choices is a convenience only.
  }
}

function loadTarget(): Target {
  const saved = loadPref(TARGET_KEY);
  return TARGETS.some((t) => t.value === saved) ? (saved as Target) : "fetch";
}

const EXAMPLE_JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0IiwibmFtZSI6IkFubiIsImV4cCI6MTc5NjA5OTc4MH0.c2ln";

/** Commands to try the tool with. */
const EXAMPLES = [
  { label: "GET with a bearer token", command: `curl 'https://api.example.com/v1/users?page=1&limit=20' \\\n  -H 'Accept: application/json' \\\n  -H 'Authorization: Bearer ${EXAMPLE_JWT}'` },
  { label: "POST JSON", command: `curl https://api.example.com/v1/orders \\\n  --json '{"item":"book","qty":2}'` },
  { label: "Form login (OAuth token)", command: "curl https://id.example.com/connect/token \\\n  -d grant_type=password \\\n  -d username=ann \\\n  -d password=s3cret" },
];

/**
 * Paste a curl command (or a fetch call, an Invoke-WebRequest): see and edit
 * what it sends, then copy it as code.
 * Nothing is sent. Typing in the command re-reads it into the form; editing
 * the form rewrites the command as tidy curl. The form keeps half-typed
 * states (an empty URL) that the command alone could not hold, and while the
 * command can't be read (mid-typing) it shows the last version that could.
 * The command and the form share the left pane (a pasted command switches to
 * the form); the code stays on the right, so every edit shows there at once.
 */
export default function CurlView() {
  const [input, setInput] = useState("");
  const [request, setRequest] = useState<CurlRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<Target>(loadTarget);
  const [view, setView] = useState<View>("command");
  const [tab, setTab] = useState<FormTab>("headers");
  const [wrap, setWrap] = useState(() => loadPref(WRAP_KEY) !== "off");
  const [hide, setHide] = useState(() => loadPref(HIDE_KEY) === "on");
  const [pasteHint, setPasteHint] = useState<string | null>(null);
  const commandBox = useRef<HTMLTextAreaElement>(null);
  // Set by a paste into the empty box: once it reads, the form is shown.
  const pasted = useRef(false);
  // The form needs a request; until there is one the command box shows.
  const shown: View = request ? view : "command";
  const sending = request ? sent(request).headers.length : 0;
  // What the command box holds: a form edit rewrites it as curl.
  const format = formatOf(input);
  const code = useMemo(() => (request ? (hide ? generateHidden(request, target) : generate(request, target)) : ""), [request, target, hide]);
  const secrets = request ? hideSecrets(request).vars.length : 0;
  // A quote in the wrong place: the command reads, but not as meant.
  const spacedUrl = !!request && /\s/.test(request.url);

  // Undo / redo over the command and the request it reads as (form edits, removals, Clear …).
  const [revision, setRevision] = useState(0);
  const [cleared, setCleared] = useState(false);
  const history = useUndo<Snapshot>(
    { input, request, error },
    (s) => {
      setInput(s.input);
      setRequest(s.request);
      setError(s.error);
      setCleared(false);
      // Fields that keep their own text (bulk edit, timeout) read the restored request; folds stay as they are.
      setRevision((n) => n + 1);
    },
    (a, b) => a.input === b.input && a.request === b.request,
  );
  const undoButton = useRef<HTMLButtonElement>(null);
  const historyRef = useRef(history);
  historyRef.current = history;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const button = undoButton.current;
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || !button || button.closest("[hidden]")) return;
      // In a text field, ⌘Z undoes its own typing.
      const el = e.target as HTMLElement;
      const typing = el.isContentEditable || el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["checkbox", "radio", "button"].includes(el.type)) || el instanceof HTMLSelectElement;
      if (typing) return;
      e.preventDefault();
      if (e.shiftKey) historyRef.current.redo();
      else historyRef.current.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** `fresh`: a new command (pasted into the empty box, an example), not an edit of the current one. */
  const onCommand = (text: string, fresh = pasted.current) => {
    // Typing merges into one step; a paste, an example or Clear is a step of its own.
    history.remember(!fresh && text !== "");
    setCleared(text === "" && !!input);
    setInput(text);
    const parsed = parseCommand(text);
    // An unreadable command (an unclosed quote while typing) keeps the last request on screen.
    // Hand edits keep the headers switched off in the form; a new command (pasted into the empty box) starts fresh.
    if (!parsed || parsed.ok) setRequest(parsed ? (request && !fresh ? keepDisabled(request, parsed.request) : parsed.request) : null);
    setError(parsed && !parsed.ok ? parsed.error : null);
    if (fresh && parsed?.ok) setView("request");
    // Cleared: start over in the command box, so typing a new one doesn't jump to the form.
    if (!parsed) setView("command");
    pasted.current = false;
  };
  const onForm = (edited: CurlRequest) => {
    history.remember(true);
    setCleared(false);
    const text = toCurl(edited);
    // Notes describe the command as it now reads (e.g. a dropped proxy is no longer there).
    const reread = parseCurl(text);
    setRequest({ ...edited, warnings: reread?.ok ? reread.request.warnings : [] });
    setInput(text);
    setError(null);
  };

  // Sent from another tool (Scratch): a new command, like a paste.
  useReceive("curl", (text) => onCommand(text, true));

  const pasteClipboard = async () => {
    let text: string | null = null;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      // Not allowed here: the box takes ⌘V.
    }
    if (text?.trim()) {
      setPasteHint(null);
      onCommand(text, true);
    } else {
      setPasteHint(text === null ? "Couldn't read the clipboard: press ⌘V in the command box." : "The clipboard is empty.");
      commandBox.current?.focus();
    }
  };

  return (
    <>
      <ToolHeader title={META.title} description={META.description} />
      <ToolBody>
        <IoLayout persistKey="curl">
          <Pane
            label={shown === "request" ? "Request" : "Command"}
            title={<Segmented label="Edit as" options={VIEWS} value={shown} onChange={setView} />}
            actions={
              <>
                <button ref={undoButton} type="button" className={styles.iconButton} aria-label="Undo" title="Undo (⌘Z)" disabled={!history.canUndo} onClick={history.undo}>
                  <Undo2 size={14} />
                </button>
                <button type="button" className={styles.iconButton} aria-label="Redo" title="Redo (⇧⌘Z)" disabled={!history.canRedo} onClick={history.redo}>
                  <Redo2 size={14} />
                </button>
                <ClearButton onClear={() => onCommand("")} disabled={!input} />
              </>
            }
          >
            {error && <PaneError message={request ? `${error} Showing the last command that could be read.` : error} />}
            {/* The form lists it with the other notes; the command box would hide it. */}
            {!error && spacedUrl && shown === "command" && (
              <div className={styles.urlWarning}>
                <Banner tone="warning">The URL has spaces in it, which curl refuses: a quote in the wrong place, or a space to write as %20.</Banner>
              </div>
            )}
            {shown === "command" ? (
              <PaneTextarea
                aria-label="Pasted command"
                placeholder={PLACEHOLDER}
                value={input}
                ref={commandBox}
                onPaste={() => (pasted.current = !input)}
                onChange={(e) => onCommand(e.target.value)}
              />
            ) : (
              // While the command can't be read, the last form is shown but locked: editing it would overwrite the command being typed.
              <div className={styles.formWrap} inert={!!error} aria-busy={!!error || undefined}>
                <RequestForm revision={revision} request={request!} onChange={onForm} tab={tab} onTab={setTab} />
              </div>
            )}
          </Pane>
          <Pane
            label="Code"
            title="Code"
            actions={
              request && (
                <>
                  <Select
                    label="Language"
                    options={TARGETS}
                    value={target}
                    onChange={(t) => {
                      setTarget(t);
                      savePref(TARGET_KEY, t);
                    }}
                  />
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Hide secrets"
                    aria-pressed={hide}
                    disabled={!secrets && !hide}
                    title={
                      !secrets && !hide
                        ? "No tokens, cookies or keys to hide"
                        : hide
                          ? "Secrets are read from environment variables: click to show them"
                          : "Read tokens, cookies and keys from environment variables, to share the code safely"
                    }
                    onClick={() => {
                      setHide(!hide);
                      savePref(HIDE_KEY, hide ? "off" : "on");
                    }}
                  >
                    {hide ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Wrap long lines"
                    aria-pressed={wrap}
                    title={wrap ? "Long lines wrap: click to scroll them sideways" : "Long lines scroll sideways: click to wrap them"}
                    onClick={() => {
                      setWrap(!wrap);
                      savePref(WRAP_KEY, wrap ? "off" : "on");
                    }}
                  >
                    <WrapText size={14} />
                  </button>
                  <SaveToScratchButton text={code} />
                  <CopyButton text={code} shortcut />
                </>
              )
            }
          >
            {request ? (
              <CodeEditor key={`${target}:${wrap}`} label="Generated code" value={code} language={HIGHLIGHT[target]} wrap={wrap} />
            ) : (
              <div className={styles.start}>
                {cleared && (
                  <p className={styles.cleared}>
                    Command cleared.{" "}
                    <button type="button" className={styles.example} onClick={history.undo}>
                      Undo
                    </button>
                  </p>
                )}
                <p>Code for the request appears here. Nothing is sent: the command is only read.</p>
                <div>
                  <Button variant="primary" onClick={pasteClipboard}>
                    <ClipboardPaste size={12} aria-hidden /> Paste from clipboard
                  </Button>
                </div>
                {pasteHint && <p className={styles.sub}>{pasteHint}</p>}
                <p className={styles.sub}>Or try an example:</p>
                <ul className={styles.examples}>
                  {EXAMPLES.map((e) => (
                    <li key={e.label}>
                      <button type="button" className={styles.example} onClick={() => onCommand(e.command, true)}>
                        {e.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Pane>
        </IoLayout>
      </ToolBody>
      <StatusBar>
        {!request && !error && <span>Paste a curl, fetch or PowerShell command</span>}
        {error && <StatusText tone="error">● Cannot read the command</StatusText>}
        {request && !error && (
          <>
            <StatusText tone={spacedUrl ? "error" : "ok"}>
              ● {request.method} {hostOf(request.url)}
              {spacedUrl && " · URL has spaces"}
            </StatusText>
            <span title="Including the ones curl adds itself (shown under the headers)">
              {sending} header{sending === 1 ? "" : "s"} sent
              {request.body ? ` · ${request.body.kind === "multipart" ? "multipart form" : `${new TextEncoder().encode(request.body.text).length.toLocaleString()} B body`}` : ""}
            </span>
            {request.warnings.length > 0 && <span>{request.warnings.length} note{request.warnings.length === 1 ? "" : "s"}</span>}
            {format !== "curl" && <span>Read as {FORMAT_LABEL[format]}</span>}
          </>
        )}
      </StatusBar>
    </>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
