import { type ReactNode, useState } from "react";
import { Banner, Segmented, TextInput, ToolHeader } from "../../shared/ui";
import { type KeyValue, KeyValueList } from "../../shared/ui/KeyValueList";
import { FieldGrid, FieldRow, StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { META } from "./meta";
import { BASE_NAME, type BaseChoice, type Width, asChar, asSize, fixedWidth, grouped, inBases, parseNumber, smallestWidth } from "./model/number";
import styles from "./Number.module.css";

const BASES = [
  { value: "auto", label: "Auto" },
  { value: "10", label: "Dec" },
  { value: "16", label: "Hex" },
  { value: "2", label: "Bin" },
  { value: "8", label: "Oct" },
] as const;

const WIDTHS = [
  { value: "auto", label: "Auto" },
  { value: "8", label: "8" },
  { value: "16", label: "16" },
  { value: "32", label: "32" },
  { value: "64", label: "64" },
] as const;

type BaseOption = (typeof BASES)[number]["value"];
type WidthOption = (typeof WIDTHS)[number]["value"];

export default function NumberView() {
  const [input, setInput] = useState("");
  const [baseOption, setBaseOption] = useState<BaseOption>("auto");
  const [widthOption, setWidthOption] = useState<WidthOption>("auto");
  const base: BaseChoice = baseOption === "auto" ? "auto" : (Number(baseOption) as BaseChoice);
  const width: Width = widthOption === "auto" ? "auto" : (Number(widthOption) as Width);
  const parsed = parseNumber(input, base);

  return (
    <>
      <ToolHeader title={META.title} description={META.description} />
      <ToolBody>
        <FieldGrid>
          <FieldRow label="Number">
            <TextInput
              mono
              className={styles.input}
              aria-label="Number"
              placeholder="255 · 0xff · 0b1111_1111 · 0o377 · -42 · 1.5 GiB"
              value={input}
              onValueChange={setInput}
            />
            <Segmented label="Input base" options={BASES} value={baseOption} onChange={setBaseOption} />
          </FieldRow>
          <FieldRow label="Bits">
            <Segmented label="Integer size" options={WIDTHS} value={widthOption} onChange={setWidthOption} />
          </FieldRow>
        </FieldGrid>

        {parsed && !parsed.ok && <Banner tone="error">{parsed.error}</Banner>}
        {parsed?.ok ? (
          <Result value={parsed.value} width={width} />
        ) : (
          !parsed && <p className={styles.hint}>Type a number in any base (0x, 0b, 0o prefixes are read), or a size like 1.5 GiB.</p>
        )}
      </ToolBody>
      <StatusBar>
        {parsed?.ok ? (
          <StatusText tone="ok">{parsed.unit ? `Read ${input.trim()} as bytes` : `Read as ${BASE_NAME[parsed.base]}`}</StatusText>
        ) : (
          <StatusText>Decimal · hex · binary · octal · any size</StatusText>
        )}
      </StatusBar>
    </>
  );
}

function Result({ value, width }: { value: bigint; width: Width }) {
  const bases = inBases(value);
  const baseItems: KeyValue[] = [
    { label: "Decimal", value: bases.decimal, display: grouped(bases.decimal) },
    { label: "Hex", value: bases.hex },
    { label: "Binary", value: bases.binary },
    { label: "Octal", value: bases.octal },
  ];
  const char = asChar(value);
  if (char) baseItems.push({ label: "Character", value: char, copy: false });

  const bits = width === "auto" ? smallestWidth(value) : width;
  const fixed = bits ? fixedWidth(value, bits) : null;
  const size = asSize(value);

  return (
    <div className={styles.groups}>
      <Group title="Bases">
        <KeyValueList items={baseItems} />
      </Group>
      <Group title={bits ? `As ${bits === 8 ? "an" : "a"} ${bits}-bit integer` : "As a fixed-size integer"}>
        {fixed ? (
          <KeyValueList
            items={[
              { label: "Unsigned", value: fixed.unsigned, display: grouped(fixed.unsigned) },
              { label: "Signed", value: fixed.signed, display: grouped(fixed.signed) },
              { label: "Hex", value: fixed.hex, copyLabel: `${bits}-bit hex` },
              { label: "Binary", value: fixed.binary, copyLabel: `${bits}-bit binary` },
            ]}
          />
        ) : (
          <p className={styles.hint}>{bits ? `Doesn't fit in ${bits} bits: from ${-(2n ** BigInt(bits - 1))} to ${2n ** BigInt(bits) - 1n}.` : "Bigger than 64 bits."}</p>
        )}
      </Group>
      {size && (
        <Group title="As a size in bytes">
          <KeyValueList
            items={[
              { label: "Binary (1024)", value: size.iec, copyLabel: "size in KiB / MiB" },
              { label: "Decimal (1000)", value: size.si, copyLabel: "size in kB / MB" },
            ]}
          />
        </Group>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.group} aria-label={title}>
      <h2 className={styles.groupTitle}>{title}</h2>
      {children}
    </section>
  );
}
