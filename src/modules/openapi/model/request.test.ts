import { describe, expect, it } from "vitest";
import { curlOf } from "./request";
import { readSpec } from "./spec";
import { PETSTORE_2, PETSTORE_3 } from "./fixtures";

describe("curlOf", () => {
  const api = readSpec(PETSTORE_3);
  const [list, create, remove] = api.operations;

  it("fills required parameters and those with an example, and the auth as a placeholder", () => {
    expect(curlOf(api, list)).toBe("curl https://api.example.com/v1/pets \\\n  -H 'X-Trace: abc' \\\n  -H 'Authorization: Bearer <token>'\n");
    expect(curlOf(api, remove)).toBe("curl -X DELETE https://api.example.com/v1/pets/0 \\\n  -H 'X-API-Key: <api-key>'\n");
  });

  it("sends the body's example as JSON", () => {
    expect(curlOf(api, create)).toBe(
      `curl https://api.example.com/v1/pets \\\n  -H 'Authorization: Bearer <token>' \\\n  -H 'Content-Type: application/json' \\\n  --data-raw '{\n  "name": "Tom"\n}'\n`,
    );
  });

  it("puts a relative server on a placeholder host, a form's file as a file to upload, basic auth as -u", () => {
    const old = readSpec({ ...PETSTORE_2, host: undefined });
    const [post, photo] = old.operations;
    expect(curlOf(old, post)).toContain("curl https://api.example.com/v2/pets \\\n  -H 'Content-Type: application/json' \\\n  -u '<user>:<password>'");
    expect(curlOf(old, photo)).toBe("curl https://api.example.com/v2/pets/id/photo \\\n  -F file=@./file \\\n  -F caption=caption\n");
  });
});
