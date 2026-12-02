// JSON value -> TypeScript interfaces. Array elements are merged, so a field
// missing from some objects becomes optional and mixed values become unions.

interface Shape {
  primitives: Set<"string" | "number" | "boolean" | "null">;
  object?: ObjectShape;
  array?: { item: Shape | null };
}

interface ObjectShape {
  fields: Map<string, { shape: Shape; seen: number }>;
  /** How many objects were merged into this shape. */
  count: number;
}

function shapeOf(value: unknown): Shape {
  const shape: Shape = { primitives: new Set() };
  if (value === null) shape.primitives.add("null");
  else if (Array.isArray(value)) shape.array = { item: value.map(shapeOf).reduce<Shape | null>((a, b) => (a ? merge(a, b) : b), null) };
  else if (typeof value === "object") {
    shape.object = {
      count: 1,
      fields: new Map(Object.entries(value as object).map(([k, v]) => [k, { shape: shapeOf(v), seen: 1 }])),
    };
  } else if (typeof value === "string") shape.primitives.add("string");
  else if (typeof value === "number" || typeof value === "bigint") shape.primitives.add("number");
  else if (typeof value === "boolean") shape.primitives.add("boolean");
  return shape;
}

function merge(a: Shape, b: Shape): Shape {
  const out: Shape = { primitives: new Set([...a.primitives, ...b.primitives]) };
  if (a.object && b.object) {
    const fields = new Map(a.object.fields);
    for (const [k, f] of b.object.fields) {
      const existing = fields.get(k);
      fields.set(k, existing ? { shape: merge(existing.shape, f.shape), seen: existing.seen + f.seen } : f);
    }
    out.object = { fields, count: a.object.count + b.object.count };
  } else out.object = a.object ?? b.object;
  if (a.array && b.array) {
    const [x, y] = [a.array.item, b.array.item];
    out.array = { item: x && y ? merge(x, y) : (x ?? y) };
  } else out.array = a.array ?? b.array;
  return out;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function pascal(name: string): string {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const joined = words.map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  return /^[A-Za-z]/.test(joined) ? joined : `T${joined}`;
}

/** items -> Item, categories -> Category; good enough for type names. */
function singular(name: string): string {
  if (/ies$/i.test(name)) return name.slice(0, -3) + "y";
  if (/[^s]s$/i.test(name)) return name.slice(0, -1);
  return `${name}Item`;
}

export function toTypeScript(value: unknown, rootName = "Root"): string {
  const declarations: string[] = [];
  const used = new Set<string>();
  const uniqueName = (base: string) => {
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}${i}`;
    used.add(name);
    return name;
  };

  const typeOf = (shape: Shape | null, name: string): string => {
    if (!shape) return "unknown";
    const parts: string[] = [];
    if (shape.object) parts.push(declare(shape.object, name));
    if (shape.array) {
      const item = typeOf(shape.array.item, singular(name));
      parts.push(/[|&]/.test(item) ? `(${item})[]` : `${item}[]`);
    }
    for (const p of ["string", "number", "boolean"] as const) if (shape.primitives.has(p)) parts.push(p);
    if (shape.primitives.has("null")) parts.push("null");
    return parts.join(" | ") || "unknown";
  };

  const declare = (obj: ObjectShape, name: string): string => {
    const typeName = uniqueName(pascal(name));
    const index = declarations.push("") - 1; // reserve the slot so parents come before children
    const lines = [...obj.fields].map(([key, f]) => {
      const optional = f.seen < obj.count ? "?" : "";
      const prop = IDENTIFIER.test(key) ? key : JSON.stringify(key);
      return `  ${prop}${optional}: ${typeOf(f.shape, key)};`;
    });
    declarations[index] = `export interface ${typeName} {\n${lines.join("\n")}${lines.length ? "\n" : ""}}`;
    return typeName;
  };

  const root = shapeOf(value);
  if (root.object && !root.array && root.primitives.size === 0) {
    declare(root.object, rootName);
  } else {
    // A root array or primitive gets a type alias; array items are named Root -> RootItem.
    used.add(pascal(rootName));
    const type = typeOf(root, rootName);
    declarations.unshift(`export type ${pascal(rootName)} = ${type};`);
  }
  return declarations.filter(Boolean).join("\n\n") + "\n";
}
