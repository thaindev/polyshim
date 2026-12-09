import { ArrowUpRight } from "lucide-react";
import { sendToTool } from "../../../shared/lib/handoff";
import { Button, Checkbox, Hint, Segmented, Select } from "../../../shared/ui";
import { FieldGrid, FieldRow } from "../../../shared/ui/layout";
import {
  BASE64_VARIANTS,
  FORMATS,
  HEX_CASES,
  HEX_SEPARATORS,
  HTML_MODES,
  URL_MODES,
  URL_MODE_HINTS,
  formatInfo,
} from "../model/catalog";
import { type CodecForm, type FormatChoice, detected, effectiveFormat, hasOptions } from "../model/form";
import styles from "../Codec.module.css";

type Update = (patch: Partial<CodecForm>) => void;

const ENCODE_CHOICES = FORMATS.map((f) => ({ value: f.id as FormatChoice, label: f.short }));
/** Decoding can also work the format out. */
const DECODE_CHOICES = [{ value: "auto" as FormatChoice, label: "Auto" }, ...ENCODE_CHOICES];

export function OptionsPanel({ form, update }: { form: CodecForm; update: Update }) {
  const decoding = form.direction === "decode";
  const format = effectiveFormat(form);

  return (
    <FieldGrid>
      <FieldRow label="Format">
        <Segmented
          label="Format"
          options={decoding ? DECODE_CHOICES : ENCODE_CHOICES}
          // Encoding has no "auto": it shows the format it will use.
          value={decoding ? form.format : (format ?? "base64")}
          onChange={(choice) => update({ format: choice })}
        />
        {/* On its own line under the bar, whatever it says, so nothing below moves while typing. */}
        {decoding && (
          <div className={styles.formatHint}>
            <FormatHint form={form} />
          </div>
        )}
      </FieldRow>

      {hasOptions(form) && (
        <FieldRow label="Options">
          <FormatOptions form={form} update={update} />
        </FieldRow>
      )}
    </FieldGrid>
  );
}

/** What decoding goes by: the format found (Auto), or how the picked one reads input. */
function FormatHint({ form }: { form: CodecForm }) {
  if (form.format !== "auto") return <Hint>{formatInfo(form.format).decodeHint}</Hint>;
  if (!form.input.trim()) return <Hint>Paste anything encoded: the format is worked out.</Hint>;
  const found = detected(form);
  if (found === "jwt")
    return (
      <>
        <Hint>This is a JWT: its claims and signature are in the JWT tool.</Hint>
        <Button onClick={() => sendToTool("jwt", form.input)}>
          <ArrowUpRight size={12} aria-hidden /> Open in JWT
        </Button>
      </>
    );
  if (!found) return <Hint tone="error">Couldn't tell the format: pick one.</Hint>;
  return (
    <span className={styles.detected}>
      Detected <strong>{formatInfo(found).label}</strong>
    </span>
  );
}

function FormatOptions({ form, update }: { form: CodecForm; update: Update }) {
  switch (effectiveFormat(form)) {
    case "base64":
      return (
        <>
          <Segmented
            label="Base64 variant"
            options={BASE64_VARIANTS}
            value={form.base64UrlSafe ? "urlSafe" : "standard"}
            onChange={(v) => update({ base64UrlSafe: v === "urlSafe" })}
          />
          <Checkbox checked={form.base64Padding} onChange={(base64Padding) => update({ base64Padding })}>
            Padding (=)
          </Checkbox>
        </>
      );
    case "hex":
      return (
        <>
          <Segmented
            label="Hex case"
            options={HEX_CASES}
            value={form.hexUppercase ? "upper" : "lower"}
            onChange={(v) => update({ hexUppercase: v === "upper" })}
          />
          <Select
            label="Hex separator"
            options={HEX_SEPARATORS}
            value={form.hexSeparator}
            onChange={(hexSeparator) => update({ hexSeparator })}
          />
        </>
      );
    case "url":
      return (
        <>
          <Select label="URL mode" options={URL_MODES} value={form.urlMode} onChange={(urlMode) => update({ urlMode })} />
          <Hint>{URL_MODE_HINTS[form.urlMode]}</Hint>
        </>
      );
    case "html":
      return (
        <Select label="HTML mode" options={HTML_MODES} value={form.htmlMode} onChange={(htmlMode) => update({ htmlMode })} />
      );
    case "base32":
      return (
        <Checkbox checked={form.base32Padding} onChange={(base32Padding) => update({ base32Padding })}>
          Padding (=)
        </Checkbox>
      );
    default:
      return null;
  }
}
