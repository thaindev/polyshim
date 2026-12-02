import { CircleCheck, FileUp } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { freshResult, isPending, lastResult, useAutoRun } from "../../shared/hooks/useAutoRun";
import { Button, Hint, Segmented, Select, TextInput, ToolHeader } from "../../shared/ui";
import { ClearButton, IoLayout, Pane, PaneError, PaneTextarea } from "../../shared/ui/IoPanes";
import { KeyValueList } from "../../shared/ui/KeyValueList";
import { FieldGrid, FieldRow, StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { cancelFileHash, runHash } from "./api";
import type { HashRequest } from "./model/types";
import { META } from "./meta";
import {
  DEFAULT_FORM,
  type HashForm,
  OUTPUT_FORMATS,
  SOURCES,
  TEXT_ENCODINGS,
  buildRequest,
  formatBytes,
  formatDigest,
  matchesDigest,
} from "./model/form";
import styles from "./Hash.module.css";

export default function HashView() {
  const [form, setForm] = useState<HashForm>(DEFAULT_FORM);
  const update = useCallback((patch: Partial<HashForm>) => setForm((f) => ({ ...f, ...patch })), []);
  const { source, text, encoding, file, key, keyEncoding } = form;
  const request = useMemo(
    () => buildRequest({ source, text, encoding, file, key, keyEncoding }),
    [source, text, encoding, file, key, keyEncoding],
  );
  // How far the file being hashed is (0–1); files go to Rust piece by piece.
  const [progress, setProgress] = useState(0);
  const run = useCallback((req: HashRequest) => runHash(req, setProgress), []);
  const state = useAutoRun(request, run, source === "file" ? 0 : undefined);
  // A file still being hashed for an older request (another file, a new key) stops; so it does when leaving.
  useEffect(() => () => cancelFileHash(), [request]);
  const result = state.status === "error" || !request ? null : lastResult(state);
  // Digests of an older input stay on screen (dimmed) while hashing, but never count as a match.
  const pending = isPending(state, request);
  const match = freshResult(state, request)?.digests.find((d) => matchesDigest(form.compare, d.hex));
  const fileInput = useRef<HTMLInputElement>(null);
  // Files dropped from Finder arrive as HTML drag events (Tauri's own drop handling is off in tauri.conf.json).
  const [dragging, setDragging] = useState(false);
  // Not read here: the file is read piece by piece while it is hashed.
  const loadFile = (picked: File | undefined) => picked && update({ file: picked });
  const comparing = form.compare.trim() !== "" && result !== null && !pending;

  return (
    <>
      <ToolHeader
        title={META.title}
        description={META.description}
        actions={<Segmented label="Source" options={SOURCES} value={source} onChange={(s) => update({ source: s })} />}
      />
      <ToolBody>
        <FieldGrid>
          <FieldRow label="HMAC key">
            <TextInput
              mono
              className={styles.grow}
              aria-label="HMAC key"
              placeholder="Optional: a key turns the digests into HMACs"
              value={key}
              onValueChange={(k) => update({ key: k })}
            />
            <Select label="Key encoding" options={TEXT_ENCODINGS} value={keyEncoding} onChange={(e) => update({ keyEncoding: e })} />
          </FieldRow>
          <FieldRow label="Compare">
            <TextInput
              mono
              className={styles.grow}
              aria-label="Expected hash"
              placeholder="Paste a hash to check it against every digest (hex or Base64)"
              value={form.compare}
              onValueChange={(compare) => update({ compare })}
            />
            {comparing && <Hint tone={match ? "ok" : "error"}>{match ? `✓ ${match.algorithm}` : "No digest matches"}</Hint>}
          </FieldRow>
        </FieldGrid>
        <IoLayout persistKey="hash">
          {source === "text" ? (
            <Pane
              label="Input"
              title="Text"
              actions={
                <>
                  <Select label="Input encoding" options={TEXT_ENCODINGS} value={encoding} onChange={(e) => update({ encoding: e })} />
                  <ClearButton onClear={() => update({ text: "" })} disabled={!text} />
                </>
              }
            >
              <PaneTextarea
                aria-label="Input text"
                placeholder="Text to hash"
                value={text}
                onChange={(e) => update({ text: e.target.value })}
              />
            </Pane>
          ) : (
            <Pane
              label="Input"
              title="File"
              actions={<ClearButton onClear={() => update({ file: null })} disabled={!file} />}
            >
              <div
                className={`${styles.picker} ${dragging ? styles.dragging : ""}`}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes("Files")) return;
                  e.preventDefault();
                  setDragging(true);
                }}
                // Moving over the icon or text inside also "leaves" the zone: only leaving the zone itself counts.
                onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  loadFile(e.dataTransfer.files[0]);
                }}
              >
                <FileUp size={28} strokeWidth={1.5} aria-hidden />
                {file ? (
                  <>
                    <p className={styles.fileName}>
                      <strong>{file.name}</strong> · {formatBytes(file.size)}
                    </p>
                    {pending && (
                      <progress className={styles.progress} aria-label="Hashing" value={progress} max={1} />
                    )}
                  </>
                ) : (
                  <p className={styles.fileName}>Drop a file here, or choose one. Hashed on this computer; nothing is uploaded.</p>
                )}
                <Button variant="primary" onClick={() => fileInput.current?.click()}>
                  {file ? "Choose another file…" : "Choose a file…"}
                </Button>
                <input
                  ref={fileInput}
                  type="file"
                  hidden
                  aria-label="File to hash"
                  onChange={(e) => {
                    loadFile(e.target.files?.[0]);
                    e.target.value = ""; // allow picking the same file again
                  }}
                />
              </div>
            </Pane>
          )}
          <Pane
            busy={pending}
            label="Digests"
            title={result?.hmac ? "HMACs" : "Digests"}
            actions={<Segmented label="Output format" options={OUTPUT_FORMATS} value={form.output} onChange={(output) => update({ output })} />}
          >
            {state.status === "error" && request ? (
              <PaneError message={state.error.message} />
            ) : result ? (
              <div className={styles.digests}>
                <KeyValueList
                  label="Digests"
                  items={result.digests.map((d) => {
                    const name = result.hmac ? `HMAC-${d.algorithm}` : d.algorithm;
                    const matched = d === match;
                    return {
                      label: name,
                      badge: matched && (
                        <span className={styles.matchBadge}>
                          <CircleCheck size={12} aria-hidden /> Match
                        </span>
                      ),
                      copyLabel: d.algorithm,
                      value: formatDigest(d.hex, form.output),
                      tone: matched ? "ok" : undefined,
                    };
                  })}
                />
              </div>
            ) : (
              <p className={styles.empty}>
                {pending ? "Hashing…" : source === "file" ? "Choose a file to hash it." : "Type or paste text to hash it."}
              </p>
            )}
          </Pane>
        </IoLayout>
      </ToolBody>
      <StatusBar>
        {!request && <span>Waiting for input</span>}
        {pending && <span>Hashing…{source === "file" && file && file.size > 0 && ` ${Math.floor(progress * 100)}%`}</span>}
        {request && state.status === "error" && <StatusText tone="error">● Failed</StatusText>}
        {result && !pending && (
          <span>
            {result.digests.length} {result.hmac ? "HMACs" : "digests"} of {formatBytes(result.bytes)}
          </span>
        )}
      </StatusBar>
    </>
  );
}
