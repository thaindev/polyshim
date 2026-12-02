import { ShieldCheck, ShieldOff } from "lucide-react";
import { useMemo } from "react";
import { type RunState, isPending, lastResult } from "../../../shared/hooks/useAutoRun";
import { Button, Select, TextArea } from "../../../shared/ui";
import { CodeEditor } from "../../../shared/ui/code/CodeEditor";
import { CopyButton, IoLayout, Pane, PaneError, SaveToScratchButton } from "../../../shared/ui/IoPanes";
import { FieldGrid, FieldRow, StatusBar, StatusText, ToolBody } from "../../../shared/ui/layout";
import { readClaims, tokenTiming } from "../model/claims";
import {
  type JwtForm,
  QUICK_EDITS,
  SECRET_ENCODINGS,
  headerAlg,
  isHmac,
  setClaims,
  signingKeyPlaceholder,
} from "../model/form";
import type { SignRequest, SignResponse } from "../model/types";
import styles from "../Jwt.module.css";
import { ClaimList } from "./ClaimList";
import { TimingNote, TimingText } from "./DecodePanel";

/** Edit the header and payload JSON; the token is re-signed after every pause in typing. */
export function EncodePanel(props: {
  form: JwtForm;
  update: (patch: Partial<JwtForm>) => void;
  request: SignRequest | null;
  state: RunState<SignResponse>;
  now: number;
}) {
  const { form, update, request, state, now } = props;
  const alg = headerAlg(form.header);
  const hmac = isHmac(alg);
  const unsigned = alg?.toLowerCase() === "none";
  const token = state.status === "error" || !request ? null : (lastResult(state)?.token ?? null);
  // `token` may be signed from the previous edit (the claims below are always current): dimmed, not copyable.
  const pending = isPending(state, request);
  const claims = useMemo(() => readClaims(form.payload, true), [form.payload]);
  const timing = tokenTiming(claims, now);
  const quickEditable = setClaims(form.payload, {}) !== null;
  const nowSeconds = Math.floor(now / 1000);
  const waiting = !form.header.trim() || !form.payload.trim() ? "Write a header and payload" : "Enter the key above to sign";

  return (
    <>
      <ToolBody>
        <FieldGrid>
          <FieldRow label={hmac ? "Secret" : "Private key"}>
            <TextArea
              mono
              rows={2}
              className={styles.key}
              aria-label="Signing key"
              placeholder={signingKeyPlaceholder(alg)}
              disabled={unsigned}
              value={form.signingKey}
              onValueChange={(signingKey) => update({ signingKey })}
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
          <Pane label="Edit" title="Header & payload">
            <div className={styles.decoded}>
              <section className={styles.section} aria-label="Payload">
                <div className={styles.sectionHead}>
                  <h2 className={styles.sectionTitle}>Payload</h2>
                  {QUICK_EDITS.map((q) => (
                    <Button
                      key={q.label}
                      className={styles.quick}
                      disabled={!quickEditable}
                      title={quickEditable ? q.title : "Needs a JSON object payload without very long numbers"}
                      onClick={() => {
                        const payload = setClaims(form.payload, q.claims(nowSeconds));
                        if (payload !== null) update({ payload });
                      }}
                    >
                      {q.label}
                    </Button>
                  ))}
                </div>
                <CodeEditor label="Payload JSON" value={form.payload} onChange={(payload) => update({ payload })} />
              </section>
              <section className={styles.section} aria-label="Header">
                <h2 className={styles.sectionTitle}>Header</h2>
                <CodeEditor
                  label="Header JSON"
                  value={form.header}
                  gutters={false}
                  onChange={(header) => update({ header })}
                />
              </section>
            </div>
          </Pane>
          <Pane
            label="Signed token"
            title="Signed token"
            busy={pending}
            actions={token && (<><SaveToScratchButton text={pending ? "" : token} /><CopyButton text={pending ? "" : token} /></>)}
          >
            {state.status === "error" && request ? (
              <PaneError message={state.error.message} />
            ) : token ? (
              <div className={styles.decoded}>
                <div className={styles.summary}>
                  <p className={`${styles.verdict} ${unsigned ? styles.error : styles.ok}`}>
                    {unsigned ? <ShieldOff size={15} aria-hidden /> : <ShieldCheck size={15} aria-hidden />}
                    <span>
                      <strong>{unsigned ? "Unsigned token" : "Signed"}</strong>
                      {alg && <span className={styles.alg}>{alg}</span>}
                    </span>
                  </p>
                  {timing && <TimingNote timing={timing} />}
                </div>
                <textarea className={styles.tokenOut} aria-label="Signed token text" readOnly value={token} />
                <ClaimList claims={claims} now={now} />
              </div>
            ) : (
              <p className={styles.empty}>{request ? "Signing…" : `${waiting}.`}</p>
            )}
          </Pane>
        </IoLayout>
      </ToolBody>
      <StatusBar>
        {!request && <span>{waiting}</span>}
        {pending && <span>Signing…</span>}
        {request && state.status === "error" && <StatusText tone="error">● Cannot sign</StatusText>}
        {token && !pending && <StatusText tone={unsigned ? "error" : "ok"}>● {unsigned ? "Unsigned" : `Signed with ${alg}`}</StatusText>}
        {token && !pending && timing && <TimingText timing={timing} />}
      </StatusBar>
    </>
  );
}
