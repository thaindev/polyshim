import { StatusBar as Bar, StatusText } from "../../../shared/ui/layout";
import { cipherInfo } from "../model/catalog";
import { type EncryptionForm, generatedValues } from "../model/form";
import type { RunState } from "../useEncryption";

export function StatusBar({ form, state, pending }: { form: EncryptionForm; state: RunState; pending: boolean }) {
  const verb = form.direction === "encrypt" ? "Encrypted" : "Decrypted";
  // Values shown above with a copy button (generated, needed to decrypt) aren't repeated here.
  const above = state.status === "success" ? generatedValues(form, state.result).map((v) => v.hex) : [];
  const showIv = state.status === "success" && state.result.ivHex && !above.includes(state.result.ivHex);
  const showSalt = state.status === "success" && state.result.saltHex && !above.includes(state.result.saltHex);

  return (
    <Bar>
      {state.status === "idle" && <span>Waiting for input</span>}
      {pending && <span>Working…</span>}
      {state.status === "error" && <StatusText tone="error">● Failed</StatusText>}
      {state.status === "success" && !pending && (
        <>
          <StatusText tone="ok">
            ● {verb} · {state.elapsedMs < 1 ? "<1" : Math.round(state.elapsedMs)} ms
          </StatusText>
          {showIv && <StatusText mono>IV {state.result.ivHex}</StatusText>}
          {showSalt && <StatusText mono>salt {state.result.saltHex}</StatusText>}
        </>
      )}
      <span>{cipherInfo(form.algorithm, form.aesMode).summary}</span>
    </Bar>
  );
}
