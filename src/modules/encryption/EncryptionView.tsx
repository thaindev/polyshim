import { TriangleAlert } from "lucide-react";
import { useCallback, useState } from "react";
import { Banner, Button, CopyIconButton, Segmented, SwapButton, ToolHeader } from "../../shared/ui";
import { FieldGrid, FieldRow, ToolBody } from "../../shared/ui/layout";
import { ConfigPanel } from "./components/ConfigPanel";
import { IoPanel } from "./components/IoPanel";
import { StatusBar } from "./components/StatusBar";
import { META } from "./meta";
import { isAes } from "./model/catalog";
import { DEFAULT_FORM, type EncryptionForm, generatedValues, kdfParamsError, setDirection, switchDirection } from "./model/form";
import { suggestFormat } from "./model/formats";
import { encodeOutput } from "./model/output";
import type { Direction } from "./model/types";
import { freshResult, isPending, useEncryption } from "./useEncryption";
import styles from "./Encryption.module.css";

const DIRECTIONS = [
  { value: "encrypt", label: "Encrypt" },
  { value: "decrypt", label: "Decrypt" },
] as const satisfies readonly { value: Direction; label: string }[];

export default function EncryptionView() {
  const [form, setForm] = useState<EncryptionForm>(DEFAULT_FORM);
  const update = useCallback((patch: Partial<EncryptionForm>) => setForm((f) => ({ ...f, ...patch })), []);
  const { state, request } = useEncryption(form);
  const pending = isPending(state, request);
  const fresh = freshResult(state, request);
  // The output as shown (in the chosen encoding), which the swap button feeds back in.
  const shown = fresh && encodeOutput(fresh.output, form.outputEncoding);
  const swappable = fresh && shown && "text" in shown ? { ...fresh, output: shown.text } : null;

  const ecb = isAes(form.algorithm) && form.aesMode === "ecb";
  const suggestion = suggestFormat(form);

  return (
    <>
      <ToolHeader
        title={META.title}
        description={META.description}
        actions={
          <>
            <Segmented label="Direction" options={DIRECTIONS} value={form.direction} onChange={(d) => setForm((f) => setDirection(f, d))} />
            <SwapButton
              label={form.direction === "encrypt" ? "Decrypt the ciphertext (use the output as input)" : "Encrypt the plaintext (use the output as input)"}
              disabled={!swappable}
              onClick={() => setForm(switchDirection(form, swappable))}
            />
          </>
        }
      />
      <ToolBody>
        <ConfigPanel form={form} update={update} replace={setForm} />
        {suggestion && (
          <div className={styles.offer} role="note">
            <span>
              This looks like CryptoJS / OpenSSL data ({suggestion.encoding}, starting with “Salted__”).
            </span>
            {/* Not orange: Copy is this screen's main button. */}
            <Button onClick={() => setForm(suggestion.next)}>Use CryptoJS format</Button>
          </div>
        )}
        {kdfParamsError(form) && <Banner tone="error">{kdfParamsError(form)}</Banner>}
        {ecb && (
          <Banner tone="warning">
            <TriangleAlert size={14} aria-hidden /> ECB uses no IV and leaks patterns in the data. Use it only to decrypt legacy data.
          </Banner>
        )}
        <IoPanel form={form} update={update} state={state} pending={pending} />
        <Generated values={generatedValues(form, fresh)} />
      </ToolBody>
      <StatusBar form={form} state={state} pending={pending} />
    </>
  );
}

/** Random values the ciphertext does not carry: without them it cannot be decrypted elsewhere. */
function Generated({ values }: { values: { label: string; hex: string }[] }) {
  if (values.length === 0) return null;
  return (
    <section aria-label="Generated values">
      <FieldGrid>
        {values.map((v) => (
          <FieldRow key={v.label} label={v.label}>
            <code className={styles.generated}>{v.hex}</code>
            <span className={styles.generatedNote}>generated (hex) · keep it to decrypt</span>
            <CopyIconButton label={v.label} value={v.hex} />
          </FieldRow>
        ))}
      </FieldGrid>
    </section>
  );
}
