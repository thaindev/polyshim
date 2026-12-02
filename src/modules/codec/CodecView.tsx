import { RotateCw } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { freshResult, isPending, lastResult, useAutoRun } from "../../shared/hooks/useAutoRun";
import { Button, Segmented, SwapButton, ToolHeader } from "../../shared/ui";
import { ClearButton, CopyButton, IoLayout, Pane, PaneTextarea } from "../../shared/ui/IoPanes";
import { OutputPane } from "../../shared/ui/OutputPane";
import { StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { runCodec } from "./api";
import { OptionsPanel } from "./components/OptionsPanel";
import { META } from "./meta";
import { formatInfo } from "./model/catalog";
import { stillEncoded } from "./model/detect";
import { type CodecForm, DEFAULT_FORM, buildRequest, detected, effectiveFormat, switchDirection } from "./model/form";
import type { BinaryInfo, CodecDirection } from "./model/types";
import styles from "./Codec.module.css";

const DIRECTIONS = [
  { value: "encode", label: "Encode" },
  { value: "decode", label: "Decode" },
] as const satisfies readonly { value: CodecDirection; label: string }[];

export default function CodecView() {
  const [form, setForm] = useState<CodecForm>(DEFAULT_FORM);
  const update = useCallback((patch: Partial<CodecForm>) => setForm((f) => ({ ...f, ...patch })), []);
  const request = useMemo(() => buildRequest(form), [form]);
  const state = useAutoRun(request, runCodec);

  const result = state.status === "error" ? null : lastResult(state);
  const output = result?.output ?? "";
  const binary = result?.binary ?? null;
  const pending = isPending(state, request);
  const fresh = freshResult(state, request);
  const encoding = form.direction === "encode";
  const format = effectiveFormat(form);
  const formatLabel = format ? formatInfo(format).label : "Encoded text";
  // A decoded result that is itself encoded (encoded twice): offer the next step.
  const again = !encoding && fresh && !fresh.binary ? stillEncoded(fresh.output) : null;

  return (
    <>
      <ToolHeader
        title={META.title}
        description={META.description}
        actions={
          <>
            {/* Changes only the direction; the swap button feeds the output back in. */}
            <Segmented label="Direction" options={DIRECTIONS} value={form.direction} onChange={(direction) => update({ direction })} />
            <SwapButton
              label={encoding ? "Decode the result (use the output as input)" : "Encode the result (use the output as input)"}
              // A hex dump of bytes isn't something to encode back.
              disabled={!fresh || !!fresh.binary}
              onClick={() => fresh && setForm(switchDirection(form, fresh.output))}
            />
          </>
        }
      />
      <ToolBody>
        <OptionsPanel form={form} update={update} />
        <IoLayout persistKey="codec">
          <Pane
            label="Input"
            title={encoding ? "Text" : formatLabel}
            actions={<ClearButton onClear={() => update({ input: "" })} disabled={!form.input} />}
          >
            <PaneTextarea
              aria-label="Input text"
              placeholder={encoding ? "Text to encode" : form.format === "auto" ? "Paste Base64, URL-encoded text, hex, HTML entities …" : `Paste ${formatLabel}`}
              value={form.input}
              onChange={(e) => update({ input: e.target.value })}
            />
          </Pane>
          {binary ? (
            <BinaryPane info={binary} dump={output} stale={pending} />
          ) : (
            <div className={styles.outputColumn}>
              {again && (
                <div className={styles.again} role="note">
                  <span>The result is still {formatInfo(again).label}-encoded.</span>
                  <Button onClick={() => setForm({ ...form, format: "auto", input: fresh!.output })}>
                    <RotateCw size={12} aria-hidden /> Decode again
                  </Button>
                </div>
              )}
              <OutputPane title={encoding ? formatLabel : "Text"} text={output} error={state.status === "error" ? state.error.message : null} stale={pending} />
            </div>
          )}
        </IoLayout>
      </ToolBody>
      <StatusBar>
        {state.status === "idle" && <span>{detected(form) === "jwt" ? "A JWT: open it in the JWT tool" : "Waiting for input"}</span>}
        {pending && <span>Working…</span>}
        {state.status === "error" && <StatusText tone="error">● Failed</StatusText>}
        {state.status === "success" && !pending && (
          <>
            <StatusText tone="ok">● {encoding ? "Encoded" : "Decoded"}</StatusText>
            <span>
              {binary
                ? `${binary.kind ?? "Binary data"} · ${bytes(binary.size)}`
                : `${form.input.length.toLocaleString()} → ${state.result.output.length.toLocaleString()} chars`}
            </span>
          </>
        )}
      </StatusBar>
    </>
  );
}

function bytes(n: number): string {
  if (n < 1024) return `${n.toLocaleString()} byte${n === 1 ? "" : "s"}`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[u]} (${n.toLocaleString()} bytes)`;
}

/** Decoded bytes that aren't text: what they are, an image preview, and their hex dump. */
function BinaryPane({ info, dump, stale }: { info: BinaryInfo; dump: string; stale: boolean }) {
  return (
    <Pane label="Output" title={info.kind ?? "Binary data"} busy={stale} actions={<CopyButton text={dump} label="Copy hex" />}>
      <div className={styles.binary}>
        <p className={styles.binaryFacts}>
          {bytes(info.size)}
          {info.mime && ` · ${info.mime}`}
          {" · not text, so shown as a hex dump"}
          {info.truncated && " (the first 64 KB)"}
        </p>
        {info.base64 && info.mime && (
          <div className={styles.preview}>
            <img src={`data:${info.mime};base64,${info.base64}`} alt={`Decoded ${info.kind ?? "image"}`} />
          </div>
        )}
        <div className={styles.dump}>
          <PaneTextarea aria-label="Hex dump" readOnly value={dump} />
        </div>
      </div>
    </Pane>
  );
}
