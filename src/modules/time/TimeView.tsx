import { Clock, Info } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useNow } from "../../shared/hooks/useNow";
import { Banner, Button, CopyIconButton, Select, TextInput, ToolHeader } from "../../shared/ui";
import { KeyValueList } from "../../shared/ui/KeyValueList";
import { FieldGrid, FieldRow, StatusBar, ToolBody } from "../../shared/ui/layout";
import { META } from "./meta";
import { type Conversion, type Row, UNITS, type Unit, convert, currentZoneName, parseInput, timeZones, zoneLookup } from "./model/convert";
import styles from "./Time.module.css";

const ZONE_KEY = "polyshim:time:zone";
const LOCAL_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

function loadZone(): string {
  try {
    return localStorage.getItem(ZONE_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveZone(zone: string) {
  try {
    localStorage.setItem(ZONE_KEY, zone);
  } catch {
    // Persistence is a convenience only.
  }
}

export default function TimeView() {
  const [input, setInput] = useState("");
  const [unit, setUnit] = useState<Unit>("auto");
  const [zone, setZone] = useState(loadZone);
  // Ticks every second: empty input shows the live current time.
  const now = useNow(1000);

  const parsed = parseInput(input, unit, now);
  const ms = parsed === null ? now : parsed.ok ? parsed.ms : null;
  const conversion = ms === null ? null : convert(ms, now, LOCAL_ZONE, zone);

  return (
    <>
      <ToolHeader title={META.title} description={META.description} />
      <ToolBody>
        <FieldGrid>
          <FieldRow label="Input">
            <TextInput
              mono
              className={styles.input}
              aria-label="Timestamp or date"
              placeholder="1796096180 · 1796096180123 · 2026-12-01T10:36:20Z · now"
              value={input}
              onValueChange={setInput}
            />
            <Button onClick={() => setInput(String(Math.floor(Date.now() / 1000)))} title="Current Unix time in seconds">
              Now
            </Button>
            <Select label="Unit" options={UNITS} value={unit} onChange={setUnit} />
          </FieldRow>
          <FieldRow label="Also in">
            <ZoneInput
              value={zone}
              onChange={(z) => {
                setZone(z);
                saveZone(z);
              }}
            />
          </FieldRow>
        </FieldGrid>

        {parsed && !parsed.ok ? (
          <Banner tone="error">{parsed.error}</Banner>
        ) : (
          conversion && <Result conversion={conversion} source={parsed ? parsed.source : "Current time (live)"} />
        )}
      </ToolBody>
      <StatusBar>
        <span>
          Now <span className={styles.mono}>{Math.floor(now / 1000)}</span>
        </span>
        <span>{zoneLabel(LOCAL_ZONE)}</span>
      </StatusBar>
    </>
  );
}

function Result({ conversion, source }: { conversion: Conversion; source: string }) {
  return (
    <section className={styles.result} aria-label="Result">
      <div className={styles.hero}>
        {conversion.zones.map((z, i) => (
          <div key={z.zone} className={styles.clock} role="group" aria-label={z.local ? "Local time" : z.zone}>
            <div className={styles.zone}>
              <span>
                {z.local ? "Local" : "Also in"} · {zoneLabel(z.zone)}
              </span>
              <span className={styles.offset}>{z.offset}</span>
              <span className={styles.zoneCopy}>
                <CopyIconButton label={`${z.zone} time`} value={z.full} />
              </span>
            </div>
            <div className={styles.time}>{z.time}</div>
            <div className={styles.date}>{z.date}</div>
            {i === 0 && (
              <div className={styles.chips}>
                <span className={`${styles.chip} ${conversion.future ? styles.future : ""}`}>
                  <Clock size={12} aria-hidden /> {conversion.relative}
                </span>
                <span className={styles.chip}>
                  <Info size={12} aria-hidden /> {source}
                </span>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className={styles.groups}>
        <Group title="Date formats" rows={conversion.formats} />
        <Group title="Unix timestamp" rows={conversion.unix} />
      </div>
    </section>
  );
}

function Group({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className={styles.group} aria-label={title}>
      <h2 className={styles.groupTitle}>{title}</h2>
      <KeyValueList items={rows} />
    </section>
  );
}

/** As people know it: the current name (Ho Chi Minh, not the Saigon WebKit lists), with spaces. */
const zoneLabel = (zone: string) => currentZoneName(zone).replaceAll("_", " ");

/**
 * Type to find one of ~400 IANA zones ("ho chi", "riyadh"): a text field with
 * suggestions instead of a long select. The zone is picked once the text names
 * one exactly; empty clears it; leaving the field shows the picked zone again.
 */
function ZoneInput({ value, onChange }: { value: string; onChange: (zone: string) => void }) {
  const zones = useMemo(() => timeZones(), []);
  // Old and current names both find a zone ("Saigon", "Ho Chi Minh").
  const byName = useMemo(() => zoneLookup(zones), [zones]);
  const [text, setText] = useState(zoneLabel(value));
  const id = useId();
  return (
    <>
      <TextInput
        className={styles.zoneInput}
        aria-label="Extra time zone"
        placeholder="Type a city or zone, e.g. Tokyo"
        list={id}
        value={text}
        onValueChange={(t) => {
          setText(t);
          const name = t.trim().replaceAll("_", " ").toLowerCase();
          if (!name) onChange("");
          else if (byName.has(name)) onChange(byName.get(name)!);
        }}
        onBlur={() => setText(zoneLabel(value))}
      />
      <datalist id={id}>
        {zones.map((z) => (
          <option key={z} value={zoneLabel(z)} />
        ))}
      </datalist>
    </>
  );
}
