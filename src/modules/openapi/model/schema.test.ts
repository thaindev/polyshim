import { describe, expect, it } from "vitest";
import { exampleOf, shortType, typeScriptOf } from "./schema";

const root = {
  components: {
    schemas: {
      Pet: {
        type: "object",
        description: "A pet\n  in the store.",
        required: ["id"],
        properties: { id: { type: "integer" }, owner: { $ref: "#/components/schemas/Owner" }, "x-kind": { enum: ["cat", "dog"] } },
      },
      Owner: { type: "object", properties: { name: { type: "string" }, pets: { type: "array", items: { $ref: "#/components/schemas/Pet" } } } },
      "Weird name": { type: "string", deprecated: true },
    },
  },
};

describe("typeScriptOf", () => {
  it("writes the schema, then each named schema it uses once, even when they use each other", () => {
    expect(typeScriptOf(root, { type: "array", items: { $ref: "#/components/schemas/Pet" } }, "Response 200")).toBe(
      [
        "type Response200 = Pet[];",
        "/** A pet in the store. */\ninterface Pet {\n  id: number;\n  owner?: Owner;\n  \"x-kind\"?: \"cat\" | \"dog\";\n}",
        "interface Owner {\n  name?: string;\n  pets?: Pet[];\n}",
      ].join("\n\n"),
    );
  });

  it("writes unions, intersections, nullables, maps and nested objects", () => {
    const schema = {
      type: "object",
      properties: {
        a: { oneOf: [{ type: "string" }, { type: "integer" }] },
        b: { type: "array", items: { anyOf: [{ type: "string" }, { type: "null" }] } },
        c: { allOf: [{ $ref: "#/components/schemas/Weird name" }, { type: "object", properties: { d: { type: "boolean" } } }] },
        e: { type: "string", nullable: true },
        f: { type: ["number", "null"] },
        g: { type: "object", additionalProperties: { type: "integer" } },
        h: { type: "object", properties: { i: { type: "string" } }, additionalProperties: true },
        j: {},
      },
    };
    expect(typeScriptOf(root, schema, "Body")).toBe(
      [
        "interface Body {",
        "  a?: string | number;",
        "  b?: (string | null)[];",
        "  c?: WeirdName & {",
        "    d?: boolean;",
        "  };",
        "  e?: string | null;",
        "  f?: number | null;",
        "  g?: Record<string, number>;",
        "  h?: {",
        "    i?: string;",
        "    [key: string]: unknown;",
        "  };",
        "  j?: unknown;",
        "}",
        "",
        "/** @deprecated */\ntype WeirdName = string;",
      ].join("\n"),
    );
  });

  it("writes a parameter's type on one line", () => {
    expect(shortType(root, { type: "array", items: { type: "string", enum: ["a", "b"] } })).toBe('("a" | "b")[]');
    expect(shortType(root, { $ref: "#/components/schemas/Owner" })).toBe("Owner");
    expect(shortType(root, undefined)).toBe("string");
  });
});

describe("exampleOf", () => {
  it("takes the schema's example, default or first value, else makes one up from the types and formats", () => {
    expect(exampleOf(root, { type: "object", properties: { at: { type: "string", format: "date-time" }, n: { type: "integer", minimum: 5 }, on: { type: "boolean", default: false }, kind: { enum: ["x", "y"] }, given: { type: "string", example: "hi" } } })).toEqual({
      at: "2024-01-01T00:00:00Z",
      n: 5,
      on: false,
      kind: "x",
      given: "hi",
    });
  });

  it("follows $refs, leaving out a schema inside itself", () => {
    expect(exampleOf(root, { $ref: "#/components/schemas/Pet" })).toEqual({ id: 0, owner: { name: "string", pets: [null] }, "x-kind": "cat" });
  });

  it("merges allOf and takes oneOf's first", () => {
    expect(exampleOf(root, { allOf: [{ type: "object", properties: { a: { type: "integer" } } }, { type: "object", properties: { b: { type: "string" } } }] })).toEqual({ a: 0, b: "string" });
    expect(exampleOf(root, { oneOf: [{ type: "boolean" }, { type: "string" }] })).toBe(true);
  });

  it("uses the fallback for a plain string (a parameter's name)", () => {
    expect(exampleOf(root, { type: "string" }, "petId")).toBe("petId");
  });
});
