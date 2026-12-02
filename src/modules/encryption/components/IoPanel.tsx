import { Select } from "../../../shared/ui";
import { ClearButton, IoLayout, Pane, PaneTextarea } from "../../../shared/ui/IoPanes";
import { OutputPane } from "../../../shared/ui/OutputPane";
import { ALL_ENCODINGS } from "../model/catalog";
import { type EncryptionForm, errorMessage } from "../model/form";
import { encodeOutput } from "../model/output";
import { type RunState, lastResult } from "../useEncryption";

export function IoPanel({
  form,
  update,
  state,
  pending,
}: {
  form: EncryptionForm;
  update: (patch: Partial<EncryptionForm>) => void;
  state: RunState;
  /** The output belongs to an older input. */
  pending: boolean;
}) {
  const encrypting = form.direction === "encrypt";
  const last = state.status === "error" ? null : lastResult(state);
  const shown = last ? encodeOutput(last.output, form.outputEncoding) : { text: "" };
  const error = state.status === "error" ? errorMessage(form, state.error) : "error" in shown ? shown.error : null;

  return (
    <IoLayout persistKey="encryption">
      <Pane
        label="Input"
        title={encrypting ? "Plaintext" : "Ciphertext"}
        actions={
          <>
            <Select
              label="Input encoding"
              options={ALL_ENCODINGS}
              value={form.inputEncoding}
              onChange={(inputEncoding) => update({ inputEncoding })}
            />
            <ClearButton onClear={() => update({ input: "" })} disabled={!form.input} />
          </>
        }
      >
        <PaneTextarea
          aria-label="Input text"
          placeholder={encrypting ? "Text to encrypt" : "Paste ciphertext"}
          value={form.input}
          onChange={(e) => update({ input: e.target.value })}
        />
      </Pane>

      <OutputPane
        title={encrypting ? "Ciphertext" : "Plaintext"}
        text={"text" in shown ? shown.text : ""}
        error={error}
        stale={pending}
        actions={
          <Select
            label="Output encoding"
            options={ALL_ENCODINGS}
            value={form.outputEncoding}
            onChange={(outputEncoding) => update({ outputEncoding })}
          />
        }
      />
    </IoLayout>
  );
}
