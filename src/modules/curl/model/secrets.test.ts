import { describe, expect, it } from "vitest";
import { parseCurl } from "./parse";
import { generateHidden, hideSecrets } from "./secrets";

const req = (text: string) => {
  const r = parseCurl(text);
  if (!r?.ok) throw new Error(r ? r.error : "empty");
  return r.request;
};

const CMD = "curl -L https://a.com -H 'Authorization: Bearer abc.def' -H 'Cookie: s=1' -H 'X-Api-Key: k1' -H 'Accept: */*'";

describe("hiding secrets", () => {
  it("finds tokens, cookies, keys and -u, naming a variable for each", () => {
    expect(hideSecrets(req(CMD)).vars).toEqual(["TOKEN", "COOKIE", "X_API_KEY"]);
    expect(hideSecrets(req("curl -u ann:pw https://a.com -H 'Authorization: Token t' -H 'X-Session: s'")).vars).toEqual(["TOKEN_TOKEN", "X_SESSION"]);
    expect(hideSecrets(req("curl -u ann:pw https://a.com")).vars).toEqual(["BASIC_AUTH"]);
    expect(hideSecrets(req("curl https://a.com -H 'Accept: */*'")).vars).toEqual([]);
  });

  it("reads them from the environment in each language", () => {
    const r = req(CMD);
    const fetch = generateHidden(r, "fetch");
    expect(fetch).toMatch(/^\/\/ Secrets come from environment variables: TOKEN, COOKIE, X_API_KEY\.\n/);
    expect(fetch).toContain('"Authorization": "Bearer " + process.env.TOKEN,');
    expect(fetch).toContain('"Cookie": process.env.COOKIE,');
    expect(fetch).toContain('"Accept": "*/*",');
    expect(fetch).not.toMatch(/abc\.def|s=1|k1/);

    const python = generateHidden(r, "python");
    expect(python).toContain("import os\nimport requests");
    expect(python).toContain('"Authorization": "Bearer " + os.environ["TOKEN"],');

    expect(generateHidden(r, "csharp")).toContain('request.Headers.TryAddWithoutValidation("Cookie", Environment.GetEnvironmentVariable("COOKIE"));');

    const go = generateHidden(r, "go");
    expect(go).toContain('req.Header.Add("X-Api-Key", os.Getenv("X_API_KEY"))');
    expect(go).toContain('\t"net/http"\n\t"os"\n)');

    const ps = generateHidden(r, "powershell");
    expect(ps).toMatch(/^# PowerShell 7\+ \(pwsh\)\n# Secrets come from environment variables: TOKEN, COOKIE, X_API_KEY\.\n/);
    expect(ps).toContain("'Authorization' = 'Bearer ' + $env:TOKEN");
    expect(ps).toContain("'Cookie' = $env:COOKIE");

    const curl = generateHidden(r, "curl");
    expect(curl).toContain(`-H 'Authorization: Bearer '"$TOKEN"`);
    expect(curl).toContain(`-H 'Cookie: '"$COOKIE"`);
    // The command still reads as the same request, with the variables in place.
    expect(req(curl.replace(/^#.*\n/, "")).headers.map((h) => h.value)).toEqual(["Bearer $TOKEN", "$COOKIE", "$X_API_KEY", "*/*"]);
  });

  it("sends -u as the header it stands for, from one variable", () => {
    const code = generateHidden(req("curl -L -u ann:pw https://a.com"), "axios");
    expect(code).toContain('"Authorization": "Basic " + process.env.BASIC_AUTH,');
    expect(code).toContain("(BASIC_AUTH: base64 of user:password)");
    expect(code).not.toContain("auth:");
  });
});
