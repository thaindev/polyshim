import { Braces, ChevronDown, ChevronRight, Terminal } from "lucide-react";
import { useMemo, useState } from "react";
import { sendToTool, useReceive } from "../../shared/lib/handoff";
import { isPending, lastResult, useAutoRun } from "../../shared/hooks/useAutoRun";
import { Banner, Button, SearchField, ToolHeader } from "../../shared/ui";
import { CodeEditor } from "../../shared/ui/code/CodeEditor";
import { ClearButton, CopyButton, IoLayout, Pane, PaneError, SaveToNotesButton } from "../../shared/ui/IoPanes";
import { StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { curlOf } from "./model/request";
import { exampleOf, shortType, typeScriptOf } from "./model/schema";
import { type Api, type Operation, parseSpec, type Schema } from "./model/spec";
import { META } from "./meta";
import styles from "./OpenApi.module.css";

const PLACEHOLDER = "openapi: 3.0.3\ninfo:\n  title: Petstore\n  version: 1.0.0\npaths:\n  /pets:\n    get:\n      summary: List pets\n      …";

/** Text that starts as JSON is colored as JSON; anything else as YAML. */
const languageOf = (text: string) => (/^\s*[{[]/.test(text) ? "json" : "yaml");

export default function OpenApiView() {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  // A spec kept in Notes, opened here ("Open in OpenAPI").
  useReceive("openapi", (text) => {
    setInput(text);
    setOpen(null);
  });
  const request = input.trim() ? input : null;
  const state = useAutoRun(request, parseSpec);
  const api = state.status === "error" || !request ? null : (lastResult(state) ?? null);
  const pending = isPending(state, request);
  const shown = useMemo(() => (api ? matching(api.operations, query) : []), [api, query]);

  return (
    <>
      <ToolHeader title={META.title} description={META.description} />
      <ToolBody>
        <IoLayout persistKey="openapi">
          <Pane
            label="Spec"
            title="Spec"
            actions={
              <>
                <SaveToNotesButton text={input} />
                <ClearButton onClear={() => setInput("")} disabled={!input} />
              </>
            }
          >
            <CodeEditor label="Spec text" placeholder={PLACEHOLDER} value={input} onChange={setInput} language={languageOf(input)} />
          </Pane>
          <Pane label="Endpoints" title={api ? `${api.title}${api.apiVersion ? ` ${api.apiVersion}` : ""}` : "Endpoints"} busy={pending && api !== null}>
            {state.status === "error" && request ? (
              <PaneError message={state.error.message} />
            ) : !api ? (
              <p className={styles.empty}>Paste an OpenAPI 3 or Swagger 2 spec, as JSON or YAML, to see its endpoints.</p>
            ) : (
              <div className={styles.endpoints}>
                {api.warnings.map((w) => (
                  <Banner key={w} tone="warning">
                    {w}
                  </Banner>
                ))}
                <SearchField className={styles.search} label="Search endpoints" placeholder="Search paths, summaries, tags" value={query} onValueChange={setQuery} />
                {api.tags.map((tag) => {
                  const ops = shown.filter((o) => o.tag === tag);
                  return (
                    ops.length > 0 && (
                      <section key={tag} aria-label={tag}>
                        <h3 className={styles.tag}>{tag}</h3>
                        <ul className={styles.list}>
                          {ops.map((op) => (
                            <li key={op.key}>
                              <button type="button" className={styles.row} aria-expanded={open === op.key} onClick={() => setOpen(open === op.key ? null : op.key)}>
                                {open === op.key ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
                                <span className={styles.method} data-method={op.method}>
                                  {op.method}
                                </span>
                                <span className={`${styles.path} ${op.deprecated ? styles.deprecated : ""}`}>{op.path}</span>
                                {op.summary && <span className={styles.summary}>{op.summary}</span>}
                              </button>
                              {open === op.key && <OperationDetail api={api} op={op} />}
                            </li>
                          ))}
                        </ul>
                      </section>
                    )
                  );
                })}
                {shown.length === 0 && <p className={styles.empty}>No endpoint matches “{query}”.</p>}
              </div>
            )}
          </Pane>
        </IoLayout>
      </ToolBody>
      <StatusBar>
        {!request && <span>Waiting for a spec</span>}
        {request && state.status === "error" && <StatusText tone="error">● Cannot read the spec</StatusText>}
        {api && (
          <StatusText tone="ok">
            ● {api.version.startsWith("2") ? "Swagger" : "OpenAPI"} {api.version} · {api.operations.length} endpoint{api.operations.length === 1 ? "" : "s"}
          </StatusText>
        )}
        {api?.server && <span className={styles.server}>{api.server}</span>}
      </StatusBar>
    </>
  );
}

function matching(operations: Operation[], query: string): Operation[] {
  const q = query.trim().toLowerCase();
  if (!q) return operations;
  return operations.filter((o) => [o.key, o.summary, o.operationId, o.tag].some((s) => s?.toLowerCase().includes(q)));
}

function OperationDetail({ api, op }: { api: Api; op: Operation }) {
  const curl = curlOf(api, op);
  // Named after the operation where it has an id, so types copied from several endpoints don't clash.
  const base = op.operationId ? op.operationId.charAt(0).toUpperCase() + op.operationId.slice(1) : "";
  return (
    <div className={styles.detail}>
      {op.deprecated && <p className={styles.note}>Deprecated</p>}
      {op.description && <p className={styles.description}>{op.description}</p>}
      <div className={styles.actions}>
        <Button onClick={() => sendToTool("curl", curl)}>
          <Terminal size={12} aria-hidden /> Open in cURL
        </Button>
        <CopyButton text={curl} label="Copy curl" primary={false} />
      </div>

      {op.params.length > 0 && (
        <section className={styles.section} aria-label="Parameters">
          <h4 className={styles.heading}>Parameters</h4>
          <table className={styles.params}>
            <tbody>
              {op.params.map((p) => (
                <tr key={`${p.in}:${p.name}`}>
                  <td className={styles.paramName}>
                    {p.name}
                    {p.required && <span className={styles.required} title="Required">*</span>}
                  </td>
                  <td className={styles.paramIn}>{p.in}</td>
                  <td className={styles.paramType}>{shortType(api.root, p.schema)}</td>
                  <td>{p.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {op.body && (
        <section className={styles.section} aria-label="Request body">
          <h4 className={styles.heading}>
            Request body <span className={styles.contentType}>{op.body.contentType}</span>
            {op.body.required && <span className={styles.required} title="Required">*</span>}
          </h4>
          {op.body.description && <p className={styles.description}>{op.body.description}</p>}
          <Types api={api} schema={op.body.schema} name={`${base}Body`} example={op.body.example} />
        </section>
      )}

      <section className={styles.section} aria-label="Responses">
        <h4 className={styles.heading}>Responses</h4>
        {op.responses.map((r) => (
          <div key={r.status} className={styles.response}>
            <div className={styles.responseHead}>
              <span className={styles.status} data-status={r.status[0]}>
                {r.status}
              </span>
              <span>{r.description}</span>
              {r.contentType && <span className={styles.contentType}>{r.contentType}</span>}
            </div>
            <Types api={api} schema={r.schema} name={`${base}Response${/^\d/.test(r.status) ? r.status : "Default"}`} example={r.example} />
          </div>
        ))}
      </section>
    </div>
  );
}

/** A schema as TypeScript, with Copy, and its example to the JSON tool. */
function Types({ api, schema, name, example }: { api: Api; schema?: Schema; name: string; example?: unknown }) {
  const types = useMemo(() => (schema ? typeScriptOf(api.root, schema, name) : null), [api.root, schema, name]);
  const sample = example !== undefined ? example : schema ? exampleOf(api.root, schema) : undefined;
  if (!types && sample === undefined) return null;
  const sampleText = typeof sample === "string" ? sample : JSON.stringify(sample, null, 2);
  return (
    <div className={styles.types}>
      <div className={styles.typesBar}>
        <span>{types ? "TypeScript" : "Example"}</span>
        {sample !== undefined && (
          <Button onClick={() => sendToTool("json", sampleText)} title="Open an example value in the JSON tool">
            <Braces size={12} aria-hidden /> Example in JSON
          </Button>
        )}
        <CopyButton text={types ?? sampleText} primary={false} />
      </div>
      <CodeEditor label={`${name} type`} value={types ?? sampleText} language={types ? "typescript" : "json"} gutters={false} />
    </div>
  );
}
