import { RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { useNow } from "../../shared/hooks/useNow";
import { isoUtc, relativeTime } from "../../shared/lib/time";
import { Button, Checkbox, Segmented, TextInput, ToolHeader } from "../../shared/ui";
import { CopyButton, IoLayout, Pane, PaneTextarea } from "../../shared/ui/IoPanes";
import { type KeyValue, KeyValueList } from "../../shared/ui/KeyValueList";
import { FieldGrid, FieldRow, StatusBar, ToolBody } from "../../shared/ui/layout";
import { META } from "./meta";
import { type IdInfo, type IdKind, MAX_COUNT, formatId, generate, inspect } from "./model/ids";
import styles from "./Uuid.module.css";

const KINDS = [
  { value: "uuid4", label: "UUID v4" },
  { value: "uuid7", label: "UUID v7" },
  { value: "ulid", label: "ULID" },
] as const satisfies readonly { value: IdKind; label: string }[];


export default function UuidView() {
  const [kind, setKind] = useState<IdKind>("uuid4");
  const [count, setCount] = useState(5);
  /** What is typed in "How many"; `count` follows it only while it is a valid number. */
  const [countText, setCountText] = useState("5");
  const [uppercase, setUppercase] = useState(false);
  const [hyphens, setHyphens] = useState(true);
  const [seed, setSeed] = useState(0);
  const [pasted, setPasted] = useState("");
  const now = useNow(30_000);

  // `seed` only forces a new batch. The format is applied separately so toggling it keeps the same ids.
  const batch = useMemo(() => generate({ kind, count, uppercase: false, hyphens: true }), [kind, count, seed]);
  const ids = useMemo(() => batch.map((id) => formatId(id, { kind, uppercase, hyphens })), [batch, kind, uppercase, hyphens]);
  const list = ids.join("\n");
  const info = pasted.trim() ? inspect(pasted) : null;

  return (
    <>
      <ToolHeader title={META.title} description={META.description} />
      <ToolBody>
        <FieldGrid>
          <FieldRow label="Generate">
            <Segmented label="Kind" options={KINDS} value={kind} onChange={setKind} />
            <TextInput
              type="number"
              min={1}
              max={MAX_COUNT}
              className={styles.count}
              aria-label="How many"
              value={countText}
              onValueChange={(v) => {
                setCountText(v);
                const n = Number(v);
                if (v.trim() && Number.isInteger(n) && n >= 1) setCount(Math.min(MAX_COUNT, n));
              }}
              onBlur={() => setCountText(String(count))}
            />
            {kind !== "ulid" && (
              <>
                <Checkbox checked={uppercase} onChange={setUppercase}>
                  Uppercase
                </Checkbox>
                <Checkbox checked={hyphens} onChange={setHyphens}>
                  Hyphens
                </Checkbox>
              </>
            )}
          </FieldRow>
        </FieldGrid>
        <IoLayout persistKey="uuid">
          <Pane
            label="Generated"
            title={`${ids.length} ${KINDS.find((k) => k.value === kind)!.label}${ids.length === 1 ? "" : "s"}`}
            actions={
              <>
                <Button onClick={() => setSeed((s) => s + 1)}>
                  <RefreshCw size={12} aria-hidden /> Regenerate
                </Button>
                <CopyButton text={list} />
              </>
            }
          >
            <PaneTextarea aria-label="Generated ids" readOnly value={list} />
          </Pane>
          <Pane label="Inspect" title="Inspect">
            <div className={styles.inspect}>
              <TextInput
                mono
                aria-label="UUID or ULID to inspect"
                placeholder="Paste a UUID or ULID"
                value={pasted}
                onValueChange={setPasted}
              />
              {info ? (
                <Details info={info} now={now} />
              ) : (
                <p className={pasted.trim() ? styles.invalid : styles.empty}>
                  {pasted.trim()
                    ? "Not a UUID (32 hex digits) or ULID (26 Crockford base32 characters)."
                    : "Shows the version, variant and creation time (v1, v6, v7, ULID)."}
                </p>
              )}
            </div>
          </Pane>
        </IoLayout>
      </ToolBody>
      <StatusBar>
        <span>{ids.length} generated</span>
        {kind !== "uuid4" && <span>Time-ordered: sorts by creation time</span>}
      </StatusBar>
    </>
  );
}

function Details({ info, now }: { info: IdInfo; now: number }) {
  const items: KeyValue[] = [
    // Descriptions, not values anyone pastes elsewhere: no copy button.
    { label: "Type", value: info.kind, copy: false },
    { label: "Version", value: info.version, copy: false },
    ...(info.variant ? [{ label: "Variant", value: info.variant, copy: false }] : []),
    ...(info.time !== undefined
      ? [
          { label: "Created (local)", value: new Date(info.time).toLocaleString(undefined, { dateStyle: "full", timeStyle: "medium" }) },
          { label: "Created (UTC)", value: `${isoUtc(info.time)} · ${relativeTime(info.time / 1000, now)}` },
        ]
      : []),
    { label: info.kind === "UUID" ? "As ULID" : "As UUID", value: info.kind === "UUID" ? info.asUlid : info.asUuid },
  ];
  return <KeyValueList label="Details" items={items} />;
}
