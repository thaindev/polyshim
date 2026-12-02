import {
  Clock,
  type LucideIcon,
  ShieldCheck,
  ShieldExclamationPoint,
  ShieldOff,
  ShieldQuestionMark,
  ShieldX,
} from "lucide-react";
import { useMemo } from "react";
import { type RunState, isPending, lastResult } from "../../../shared/hooks/useAutoRun";
import { CopyIconButton, Select, TextArea } from "../../../shared/ui";
import { CodeEditor } from "../../../shared/ui/code/CodeEditor";
import { ClearButton, CopyButton, IoLayout, Pane, PaneError, SaveToScratchButton } from "../../../shared/ui/IoPanes";
import { FieldGrid, FieldRow, StatusBar, StatusText, ToolBody } from "../../../shared/ui/layout";
import { type Claim, readClaims, tokenTiming } from "../model/claims";
import { type JwtForm, SECRET_ENCODINGS, isHmac, keyPlaceholder, secretWhitespaceHint } from "../model/form";
import type { JwtRequest, JwtResponse, SignatureStatus } from "../model/types";
import styles from "../Jwt.module.css";
import { ClaimList } from "./ClaimList";

const VERDICTS: Record<SignatureStatus, { icon: LucideIcon; text: string; tone: "ok" | "error" | "muted" }> = {
  valid: { icon: ShieldCheck, text: "Signature verified", tone: "ok" },
  invalid: { icon: ShieldX, text: "Invalid signature", tone: "error" },
  error: { icon: ShieldExclamationPoint, text: "Cannot verify", tone: "error" },
  unsigned: { icon: ShieldOff, text: "Not signed", tone: "error" },
  notChecked: { icon: ShieldQuestionMark, text: "Signature not checked", tone: "muted" },
};

/** Paste a token: see its claims, payload and header, and verify its signature. */
export function DecodePanel(props: {
  form: JwtForm;
  update: (patch: Partial<JwtForm>) => void;
  request: JwtRequest | null;
  state: RunState<JwtResponse>;
  now: number;
}) {
  const { form, update, request, state, now } = props;
  const result = state.status === "error" || !request ? null : lastResult(state);
  // `result` may be for the previous token or key: shown dimmed, but its verdict is not reported.
  const pending = isPending(state, request);
  const claims = useMemo(() => (result ? readClaims(result.payload, result.payloadIsJson) : []), [result]);
  const timing = tokenTiming(claims, now);
  const hmac = isHmac(result?.alg);
  // A stray space or line break is the most common reason a correct secret "fails".
  const hint = result?.signature.status === "invalid" && hmac ? secretWhitespaceHint(form) : null;

  return (
    <>
      <ToolBody>
        <FieldGrid>
          <FieldRow label={hmac ? "Secret" : "Key"}>
            <TextArea
              mono
              rows={2}
              className={styles.key}
              aria-label="Verification key"
              placeholder={keyPlaceholder(result?.alg)}
              value={form.key}
              onValueChange={(key) => update({ key })}
            />
            {hmac && (
              <Select
                label="Secret encoding"
                options={SECRET_ENCODINGS}
                value={form.secretEncoding}
                onChange={(secretEncoding) => update({ secretEncoding })}
              />
            )}
          </FieldRow>
        </FieldGrid>
        <IoLayout persistKey="jwt">
          <Pane
            label="Token"
            title="Token"
            actions={<ClearButton onClear={() => update({ token: "" })} disabled={!form.token} />}
          >
            {/* Header, payload and signature each in their own color. */}
            <CodeEditor
              label="Token text"
              language="jwt"
              gutters={false}
              placeholder="Paste a JWT (eyJ…), with or without “Bearer ”"
              value={form.token}
              onChange={(token) => update({ token })}
            />
          </Pane>
          <Pane
            label="Decoded"
            title="Decoded"
            busy={pending}
            actions={result && (<><SaveToScratchButton text={pending ? "" : result.payload} /><CopyButton text={pending ? "" : result.payload} label="Copy payload" /></>)}
          >
            {state.status === "error" && request ? (
              <PaneError message={state.error.message} />
            ) : result ? (
              <Decoded result={result} claims={claims} timing={timing} now={now} hint={hint} />
            ) : (
              <p className={styles.empty}>Paste a token to see its header, payload and claims.</p>
            )}
          </Pane>
        </IoLayout>
      </ToolBody>
      <StatusBar>
        {!request && <span>Waiting for a token</span>}
        {pending && <span>Decoding…</span>}
        {request && state.status === "error" && <StatusText tone="error">● Invalid token</StatusText>}
        {result && !pending && <SignatureStatusText status={result.signature.status} />}
        {result && !pending && timing && <TimingText timing={timing} />}
      </StatusBar>
    </>
  );
}

function Decoded(props: {
  result: JwtResponse;
  claims: Claim[];
  timing: ReturnType<typeof tokenTiming>;
  now: number;
  /** Extra explanation for an invalid signature. */
  hint: string | null;
}) {
  const { result, claims, timing, now, hint } = props;
  const verdict = VERDICTS[result.signature.status];
  const detail =
    result.signature.message ??
    hint ??
    (result.signature.status === "notChecked" ? "Enter the secret or public key above to verify it." : null);

  return (
    <div className={styles.decoded}>
      <div className={styles.summary}>
        <p className={`${styles.verdict} ${styles[verdict.tone]}`}>
          <verdict.icon size={15} aria-hidden />
          <span>
            <strong>{verdict.text}</strong>
            {result.alg && <span className={styles.alg}>{result.alg}</span>}
            {detail && <span className={styles.detail}>{detail}</span>}
          </span>
        </p>
        {timing && <TimingNote timing={timing} />}
      </div>

      <ClaimList claims={claims} now={now} />

      <section className={styles.section} aria-label="Payload">
        <h2 className={styles.sectionTitle}>Payload</h2>
        <CodeEditor label="Payload JSON" value={result.payload} language={result.payloadIsJson ? "json" : "text"} />
      </section>

      <section className={styles.section} aria-label="Header">
        <h2 className={styles.sectionTitle}>
          Header <CopyIconButton label="header" value={result.header} />
        </h2>
        <CodeEditor label="Header JSON" value={result.header} gutters={false} />
      </section>
    </div>
  );
}

type Timing = NonNullable<ReturnType<typeof tokenTiming>>;

/** Expiry callout, shared with the encode panel. */
export function TimingNote({ timing }: { timing: Timing }) {
  return (
    <p className={`${styles.verdict} ${styles[timing.tone]}`}>
      <Clock size={15} aria-hidden />
      <strong>{timing.text}</strong>
    </p>
  );
}

export function TimingText({ timing }: { timing: Timing }) {
  return <StatusText tone={timing.tone === "warn" ? undefined : timing.tone}>{timing.text}</StatusText>;
}

function SignatureStatusText({ status }: { status: SignatureStatus }) {
  const { text, tone } = VERDICTS[status];
  return tone === "muted" ? <span>{text}</span> : <StatusText tone={tone}>● {text}</StatusText>;
}
