import { Eye, EyeOff, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button, Checkbox, Hint, Select, Segmented, TextInput } from "../../../shared/ui";
import { FieldGrid, FieldRow } from "../../../shared/ui/layout";
import { randomHex } from "../../../shared/lib/random";
import { AES_MODES, ALGORITHMS, ALL_ENCODINGS, BINARY_ENCODINGS, HASHES, KDFS, cipherInfo, isAes } from "../model/catalog";
import { type EncryptionForm, type KeySource, byteLength, ivIsDerived } from "../model/form";
import { FORMATS, formatById, selectFormat } from "../model/formats";
import type { Encoding } from "../model/types";
import styles from "../Encryption.module.css";

type Update = (patch: Partial<EncryptionForm>) => void;

/** Binary encodings first: keys, IVs and salts are rarely plain text. */
const KEY_ENCODINGS = [...BINARY_ENCODINGS, { value: "utf8", label: "utf8" }] as const;

const KEY_SOURCES = [
  { value: "raw", label: "Raw key" },
  { value: "passphrase", label: "Passphrase" },
] as const satisfies readonly { value: KeySource; label: string }[];

export function ConfigPanel({
  form,
  update,
  replace,
}: {
  form: EncryptionForm;
  update: Update;
  replace: (f: EncryptionForm) => void;
}) {
  const info = cipherInfo(form.algorithm, form.aesMode);
  const encrypting = form.direction === "encrypt";
  const passphrase = form.keySource === "passphrase";
  // A known format fixes everything except the key (and AAD); custom shows all.
  const custom = form.format === "custom";
  const format = formatById(form.format);
  const showIv = custom && info.ivBytes > 0 && !ivIsDerived(form);
  const showSalt = custom && passphrase && form.kdf !== "openssl";

  return (
    <FieldGrid>
      <FieldRow label="Format">
        <Select
          label="Format"
          options={FORMATS.map((f) => ({ value: f.id, label: f.label }))}
          value={form.format}
          onChange={(id) => replace(selectFormat(form, id))}
        />
      </FieldRow>

      {!custom && (
        <FieldRow label="">
          <details className={styles.details}>
            <summary>Details</summary>
            <ul>
              {format.details.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
        </FieldRow>
      )}

      {custom && (
        <FieldRow label="Algorithm">
          <Select label="Algorithm" options={ALGORITHMS} value={form.algorithm} onChange={(algorithm) => update({ algorithm })} />
          {isAes(form.algorithm) && (
            <Select label="Mode" options={AES_MODES} value={form.aesMode} onChange={(aesMode) => update({ aesMode })} />
          )}
        </FieldRow>
      )}

      <FieldRow label={!custom && passphrase ? "Passphrase" : "Key"}>
        {custom && (
          <Segmented label="Key source" options={KEY_SOURCES} value={form.keySource} onChange={(keySource) => update({ keySource })} />
        )}
        {passphrase ? (
          <PassphraseInput value={form.passphrase} onChange={(passphrase) => update({ passphrase })} />
        ) : (
          <>
            <TextInput
              mono
              aria-label="Key"
              placeholder={`${info.keyBytes}-byte key`}
              className={styles.grow}
              value={form.key}
              onValueChange={(key) => update({ key })}
            />
            <EncodingSelect label="Key encoding" value={form.keyEncoding} onChange={(keyEncoding) => update({ keyEncoding })} />
            <LengthHint value={form.key} encoding={form.keyEncoding} expected={info.keyBytes} />
          </>
        )}
      </FieldRow>

      {custom && passphrase && (
        <FieldRow label="KDF">
          <Select label="KDF" options={KDFS} value={form.kdf} onChange={(kdf) => update({ kdf })} />
          <KdfParams form={form} update={update} />
        </FieldRow>
      )}

      {showSalt && (
        <FieldRow label="Salt">
          <TextInput
            mono
            aria-label="Salt"
            placeholder={encrypting ? "Random if empty" : "Salt used when encrypting"}
            className={styles.grow}
            value={form.salt}
            onValueChange={(salt) => update({ salt })}
          />
          <EncodingSelect label="Salt encoding" value={form.saltEncoding} onChange={(saltEncoding) => update({ saltEncoding })} />
          {encrypting && <Button onClick={() => update({ salt: randomHex(16), saltEncoding: "hex" })}><RefreshCw size={12} aria-hidden /> Random</Button>}
        </FieldRow>
      )}

      {showIv && (
        <FieldRow label="IV / Nonce">
          {!form.ivPrepended && (
            <>
              <TextInput
                mono
                aria-label="IV"
                placeholder={encrypting ? "Random if empty" : `${info.ivBytes}-byte IV/nonce`}
                className={styles.grow}
                value={form.iv}
                onValueChange={(iv) => update({ iv })}
              />
              <EncodingSelect label="IV encoding" value={form.ivEncoding} onChange={(ivEncoding) => update({ ivEncoding })} />
              {encrypting && (
                <Button onClick={() => update({ iv: randomHex(info.ivBytes), ivEncoding: "hex" })}><RefreshCw size={12} aria-hidden /> Random</Button>
              )}
            </>
          )}
          <Checkbox checked={form.ivPrepended} onChange={(ivPrepended) => update({ ivPrepended })}>
            {encrypting ? "Prepend to output" : "Prepended to ciphertext"} ({info.ivBytes} bytes)
          </Checkbox>
        </FieldRow>
      )}

      {info.aead && (
        <FieldRow label="AAD">
          <TextInput
            mono
            aria-label="AAD"
            placeholder="Optional additional authenticated data"
            className={styles.grow}
            value={form.aad}
            onValueChange={(aad) => update({ aad })}
          />
          <Select label="AAD encoding" options={ALL_ENCODINGS} value={form.aadEncoding} onChange={(aadEncoding) => update({ aadEncoding })} />
        </FieldRow>
      )}
    </FieldGrid>
  );
}

function EncodingSelect(props: { label: string; value: Encoding; onChange: (v: Encoding) => void }) {
  return <Select options={KEY_ENCODINGS} {...props} />;
}

function LengthHint({ value, encoding, expected }: { value: string; encoding: Encoding; expected: number }) {
  if (!value.trim()) return <Hint>{expected} bytes</Hint>;
  const actual = byteLength(value, encoding);
  if (actual === null) return <Hint tone="error">invalid {encoding}</Hint>;
  const ok = actual === expected;
  return <Hint tone={ok ? "ok" : "error"}>{ok ? `${actual} bytes ✓` : `${actual} / ${expected} bytes`}</Hint>;
}

function KdfParams({ form, update }: { form: EncryptionForm; update: Update }) {
  switch (form.kdf) {
    case "pbkdf2":
      return (
        <>
          <Select label="PBKDF2 hash" options={HASHES} value={form.pbkdf2Hash} onChange={(pbkdf2Hash) => update({ pbkdf2Hash })} />
          <NumberField label="Iterations" value={form.pbkdf2Iterations} onChange={(pbkdf2Iterations) => update({ pbkdf2Iterations })} />
        </>
      );
    case "scrypt":
      return (
        <>
          <NumberField label="log₂N" value={form.scryptLogN} onChange={(scryptLogN) => update({ scryptLogN })} />
          <NumberField label="r" value={form.scryptR} onChange={(scryptR) => update({ scryptR })} />
          <NumberField label="p" value={form.scryptP} onChange={(scryptP) => update({ scryptP })} />
        </>
      );
    case "argon2id":
      return (
        <>
          <NumberField label="Memory KiB" value={form.argonMemoryKib} onChange={(argonMemoryKib) => update({ argonMemoryKib })} />
          <NumberField label="Iterations" value={form.argonIterations} onChange={(argonIterations) => update({ argonIterations })} />
          <NumberField label="Parallelism" value={form.argonParallelism} onChange={(argonParallelism) => update({ argonParallelism })} />
        </>
      );
    case "openssl":
      return <Hint>MD5, 1 round · salt and IV are read from the “Salted__” header</Hint>;
  }
}

/** Shows 600,000 at rest; while focused, the plain digits as typed (so the caret doesn't jump). */
function NumberField(props: { label: string; value: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const plain = Number.isFinite(props.value) ? String(props.value) : "";
  const grouped = Number.isFinite(props.value) ? props.value.toLocaleString("en-US") : "";
  return (
    <>
      <Hint>{props.label}</Hint>
      <TextInput
        mono
        inputMode="numeric"
        aria-label={props.label}
        className={styles.number}
        value={draft ?? grouped}
        onFocus={() => setDraft(plain)}
        onBlur={() => setDraft(null)}
        onValueChange={(v) => {
          setDraft(v);
          const digits = v.replace(/[\s,_]/g, "");
          props.onChange(digits === "" ? NaN : Number(digits));
        }}
      />
    </>
  );
}

/** Hidden by default; the eye shows it to check for typos (a wrong passphrase only says "bad padding"). */
function PassphraseInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [shown, setShown] = useState(false);
  return (
    <div className={styles.secret}>
      <TextInput
        type={shown ? "text" : "password"}
        mono={shown}
        aria-label="Passphrase"
        placeholder="Passphrase"
        value={value}
        onValueChange={onChange}
      />
      <button
        type="button"
        className={styles.reveal}
        aria-label={shown ? "Hide passphrase" : "Show passphrase"}
        aria-pressed={shown}
        title={shown ? "Hide" : "Show"}
        onClick={() => setShown((s) => !s)}
      >
        {shown ? <EyeOff size={13} /> : <Eye size={13} />}
      </button>
    </div>
  );
}
