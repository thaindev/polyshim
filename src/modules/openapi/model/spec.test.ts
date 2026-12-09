import { describe, expect, it } from "vitest";
import { PETSTORE_2, PETSTORE_3 } from "./fixtures";
import { parseSpec, readSpec } from "./spec";

describe("reading an OpenAPI 3 document", () => {
  const api = readSpec(PETSTORE_3);

  it("reads its title, version and server (with its variables' defaults)", () => {
    expect(api).toMatchObject({ version: "3.0.3", title: "Petstore", apiVersion: "1.2.0", server: "https://api.example.com/v1", warnings: [] });
  });

  it("lists every operation in order, grouped under its first tag (untagged under default)", () => {
    expect(api.operations.map((o) => `${o.key} ${o.tag}`)).toEqual(["GET /pets pets", "POST /pets pets", "DELETE /pets/{petId} default", "GET /health default"]);
    expect(api.tags).toEqual(["pets", "default"]);
  });

  it("reads parameters, its path's ones too, following $refs", () => {
    const [list, , remove] = api.operations;
    expect(list.params).toEqual([
      { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1 }, description: undefined, example: undefined },
      { name: "X-Trace", in: "header", required: true, schema: { type: "string" }, description: undefined, example: "abc" },
    ]);
    expect(remove.params[0]).toMatchObject({ name: "petId", in: "path", required: true });
    expect(remove.deprecated).toBe(true);
  });

  it("takes the JSON body and responses, and their examples", () => {
    const [list, create, , health] = api.operations;
    expect(create.body).toMatchObject({ contentType: "application/json", required: true, schema: { $ref: "#/components/schemas/Pet" }, example: { name: "Tom" } });
    expect(list.responses[0]).toMatchObject({ status: "200", description: "The pets", contentType: "application/json" });
    expect(create.responses[1]).toMatchObject({ status: "default", description: "Error", contentType: "application/problem+json" });
    expect(health.responses[0]).toMatchObject({ contentType: "text/plain", example: "ok", schema: undefined });
  });

  it("reads the auth each operation asks for, its own over the document's", () => {
    expect(api.operations[0].auth).toEqual({ kind: "bearer" });
    expect(api.operations[2].auth).toEqual({ kind: "apiKey", name: "X-API-Key", in: "header" });
  });
});

describe("reading a Swagger 2 document", () => {
  const api = readSpec(PETSTORE_2);

  it("makes its server of host, base path and https", () => {
    expect(api).toMatchObject({ version: "2.0", title: "Old store", server: "https://petstore.example.com/v2" });
  });

  it("makes a body parameter the body, and form fields a form schema", () => {
    const [create, photo] = api.operations;
    expect(create.body).toMatchObject({ contentType: "application/json", required: true, schema: { $ref: "#/definitions/Pet" } });
    expect(create.responses[0]).toMatchObject({ contentType: "application/json", schema: { $ref: "#/definitions/Pet" } });
    expect(create.auth).toEqual({ kind: "basic" });
    expect(photo.params).toEqual([{ name: "id", in: "path", required: true, schema: { type: "string" }, description: undefined, example: undefined }]);
    expect(photo.body).toEqual({
      contentType: "multipart/form-data",
      required: true,
      schema: { type: "object", properties: { file: { type: "string", format: "binary" }, caption: { type: "string" } }, required: ["file"] },
    });
  });
});

describe("parseSpec", () => {
  it("reads YAML as well as JSON", async () => {
    const api = await parseSpec('openapi: 3.1.0\ninfo:\n  title: Mini\n  version: "1"\npaths:\n  /a:\n    get:\n      responses:\n        "200":\n          description: OK\n');
    expect(api.operations.map((o) => o.key)).toEqual(["GET /a"]);
  });

  it("says what is wrong", async () => {
    await expect(parseSpec("{ not: [json")).rejects.toThrow(/Not JSON or YAML/);
    await expect(parseSpec('{"name": "x"}')).rejects.toThrow(/Not an OpenAPI document/);
  });

  it("doesn't follow references to other files, and says so", () => {
    const api = readSpec({ openapi: "3.0.0", info: {}, paths: { "/a": { $ref: "other.yaml#/paths/a" } } });
    expect(api.operations).toEqual([]);
    expect(api.warnings).toEqual(["References to other files aren't followed (other.yaml#/paths/a)"]);
  });
});
