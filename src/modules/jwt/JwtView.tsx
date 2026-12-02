import { useCallback, useMemo, useState } from "react";
import { freshResult, useAutoRun } from "../../shared/hooks/useAutoRun";
import { useNow } from "../../shared/hooks/useNow";
import { useReceive } from "../../shared/lib/handoff";
import { Segmented, ToolHeader } from "../../shared/ui";
import { runJwt, signJwt } from "./api";
import { DecodePanel } from "./components/DecodePanel";
import { EncodePanel } from "./components/EncodePanel";
import { META } from "./meta";
import { DEFAULT_FORM, type JwtForm, type JwtMode, MODES, buildRequest, buildSignRequest, toDecode, toEncode } from "./model/form";

/** Relative times ("expires in 3 minutes") refresh this often while the tool is visible. */
const CLOCK_TICK_MS = 30_000;

export default function JwtView() {
  const [form, setForm] = useState<JwtForm>(DEFAULT_FORM);
  const update = useCallback((patch: Partial<JwtForm>) => setForm((f) => ({ ...f, ...patch })), []);
  const now = useNow(CLOCK_TICK_MS);
  // A token sent from another tool (Encode / Decode): decoded here.
  useReceive("jwt", (token) => setForm((f) => ({ ...f, mode: "decode", token })));

  // Each request depends only on its own fields, so editing in one mode doesn't re-run the other.
  const { token, key, secretEncoding, mode, header, payload, signingKey } = form;
  const decodeRequest = useMemo(() => buildRequest({ token, key, secretEncoding }), [token, key, secretEncoding]);
  const decodeState = useAutoRun(decodeRequest, runJwt);
  const signRequest = useMemo(
    () => buildSignRequest({ mode, header, payload, signingKey, secretEncoding }),
    [mode, header, payload, signingKey, secretEncoding],
  );
  const signState = useAutoRun(signRequest, signJwt);

  // Switching carries the work across: decoded token -> editor, signed token -> decoder.
  const switchMode = (next: JwtMode) => {
    if (next === mode) return;
    // Only results of the current input: an older token still on screen must not be carried over.
    const decoded = freshResult(decodeState, decodeRequest);
    const signed = freshResult(signState, signRequest)?.token ?? null;
    setForm(next === "encode" ? toEncode(form, decoded, Date.now()) : toDecode(form, signed));
  };

  return (
    <>
      <ToolHeader
        title={META.title}
        description={META.description}
        actions={<Segmented label="Mode" options={MODES} value={mode} onChange={switchMode} />}
      />
      {mode === "decode" ? (
        <DecodePanel form={form} update={update} request={decodeRequest} state={decodeState} now={now} />
      ) : (
        <EncodePanel form={form} update={update} request={signRequest} state={signState} now={now} />
      )}
    </>
  );
}
