import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendToTool } from "../../shared/lib/handoff";
import type { CodeEditorProps } from "../../shared/ui/code/CodeEditor";
import JwtView from "./JwtView";
import { runJwt, signJwt } from "./api";
import type { JwtRequest, JwtResponse, SignRequest } from "./model/types";

vi.mock("./api", () => ({ runJwt: vi.fn(), signJwt: vi.fn() }));
// CodeMirror is covered by its own tests; a textarea keeps view tests simple.
vi.mock("../../shared/ui/code/CodeEditor", () => ({
  CodeEditor: (p: CodeEditorProps) => (
    <textarea aria-label={p.label} value={p.value} readOnly={!p.onChange} onChange={(e) => p.onChange?.(e.target.value)} />
  ),
}));

const run = vi.mocked(runJwt);
const sign = vi.mocked(signJwt);
const lastRequest = (): JwtRequest => run.mock.calls.at(-1)![0];
const lastSignRequest = (): SignRequest => sign.mock.calls.at(-1)![0];

const response = (patch: Partial<JwtResponse> = {}): JwtResponse => ({
  header: '{\n  "alg": "HS256"\n}',
  payload: '{\n  "sub": "42",\n  "exp": 4102444800\n}',
  payloadIsJson: true,
  alg: "HS256",
  signature: { status: "notChecked", message: null },
  ...patch,
});

/** `type` treats { and [ as key syntax; tokens are pasted anyway. */
const paste = (label: string, text: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });

describe("JwtView", () => {
  beforeEach(() => {
    run.mockReset();
    run.mockResolvedValue(response());
    sign.mockReset();
    sign.mockResolvedValue({ token: "new.signed.token" });
  });

  it("waits for a token", () => {
    render(<JwtView />);
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for a token");
    expect(run).not.toHaveBeenCalled();
  });

  it("decodes a pasted token and explains its claims", async () => {
    render(<JwtView />);
    paste("Token text", "a.b.c");

    await waitFor(() => expect(screen.getByLabelText("Payload JSON")).toHaveValue(response().payload));
    expect(lastRequest()).toEqual({ token: "a.b.c", key: null });
    expect(screen.getByLabelText("Header JSON")).toHaveValue(response().header);

    const claims = within(screen.getByRole("region", { name: "Claims" }));
    expect(claims.getByText("Subject")).toBeInTheDocument();
    expect(claims.getByText("42")).toBeInTheDocument();
    expect(claims.getByText(/\(in \d+ years\)/)).toBeInTheDocument();

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Signature not checked");
    expect(status).toHaveTextContent(/Expires in \d+ years/);
    expect(screen.getByText("Enter the secret or public key above to verify it.")).toBeInTheDocument();
  });

  it("asks for a secret with an encoding for HMAC tokens and sends it", async () => {
    render(<JwtView />);
    paste("Token text", "a.b.c");
    await screen.findByLabelText("Secret encoding");
    expect(screen.getByText("Secret")).toBeInTheDocument();
    expect(screen.getByLabelText("Verification key")).toHaveAttribute("placeholder", "Shared secret for HS256");

    run.mockResolvedValue(response({ signature: { status: "valid", message: null } }));
    await userEvent.selectOptions(screen.getByLabelText("Secret encoding"), "base64");
    await userEvent.type(screen.getByLabelText("Verification key"), "c2VjcmV0");

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Signature verified"));
    expect(lastRequest()).toEqual({ token: "a.b.c", key: { value: "c2VjcmV0", secretEncoding: "base64" } });
  });

  it("asks for a public key for asymmetric tokens and shows key problems", async () => {
    run.mockResolvedValue(
      response({ alg: "RS256", signature: { status: "error", message: "RS256 needs a public key: PEM, certificate, JWK or JWKS" } }),
    );
    render(<JwtView />);
    paste("Token text", "a.b.c");

    await screen.findByText("Cannot verify");
    expect(screen.getByText("RS256 needs a public key: PEM, certificate, JWK or JWKS")).toBeInTheDocument();
    expect(screen.queryByLabelText("Secret encoding")).not.toBeInTheDocument();
    expect(screen.getByText("Key")).toBeInTheDocument();
  });

  it("reports tokens that cannot be decoded", async () => {
    run.mockRejectedValue({ code: "invalidToken", message: "expected 3 parts separated by dots (header.payload.signature), found 1" });
    render(<JwtView />);
    paste("Token text", "nope");

    expect(await screen.findByRole("alert")).toHaveTextContent("found 1");
    expect(screen.getByRole("status")).toHaveTextContent("Invalid token");
  });

  it("puts claims first, then the payload, then the header, with UTC times", async () => {
    render(<JwtView />);
    paste("Token text", "a.b.c");
    const claims = await screen.findByRole("region", { name: "Claims" });
    const order = screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"));
    expect(order).toEqual(["Token", "Decoded", "Claims", "Payload", "Header"]);
    expect(within(claims).getByText("2100-01-01T00:00:00Z · 4102444800")).toBeInTheDocument();
  });

  it("hints at whitespace around a secret that fails to verify", async () => {
    run.mockResolvedValue(response({ signature: { status: "invalid", message: null } }));
    render(<JwtView />);
    paste("Token text", "a.b.c");
    paste("Verification key", "secret ");
    expect(await screen.findByText(/starts or ends with whitespace/)).toBeInTheDocument();
  });

  it("flags expired and unsigned tokens", async () => {
    run.mockResolvedValue(
      response({
        alg: "none",
        payload: '{\n  "exp": 1000000000\n}',
        signature: { status: "unsigned", message: "alg is \"none\": the token is not signed, so anyone could have made it" },
      }),
    );
    render(<JwtView />);
    paste("Token text", "a.b.");

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Not signed"));
    expect(screen.getByRole("status")).toHaveTextContent(/Expired \d+ years ago/);
  });

  describe("encode", () => {
    it("edits the decoded token and re-signs it with the same secret", async () => {
      render(<JwtView />);
      paste("Token text", "a.b.c");
      paste("Verification key", "secret");
      await screen.findByLabelText("Payload JSON");

      await userEvent.click(screen.getByRole("radio", { name: "Encode" }));
      expect(screen.getByLabelText("Payload JSON")).toHaveValue(response().payload);
      expect(screen.getByLabelText("Header JSON")).toHaveValue(response().header);
      expect(screen.getByLabelText("Signing key")).toHaveValue("secret");

      paste("Payload JSON", '{"sub":"admin"}');
      await waitFor(() => expect(lastSignRequest()).toEqual({
        header: response().header,
        payload: '{"sub":"admin"}',
        key: { value: "secret", secretEncoding: "utf8" },
      }));
      expect(await screen.findByLabelText("Signed token text")).toHaveValue("new.signed.token");
      expect(screen.getByRole("status")).toHaveTextContent("Signed with HS256");
    });

    it("bumps exp with a quick edit", async () => {
      render(<JwtView />);
      await userEvent.click(screen.getByRole("radio", { name: "Encode" }));
      paste("Payload JSON", '{"sub":"x","exp":1}');
      await userEvent.click(screen.getByRole("button", { name: "exp +1h" }));

      const edited = JSON.parse((screen.getByLabelText("Payload JSON") as HTMLTextAreaElement).value);
      expect(edited.sub).toBe("x");
      expect(edited.exp).toBeGreaterThan(Date.now() / 1000 + 3500);
      expect(screen.getByRole("status")).toHaveTextContent(/Enter the key above to sign/);
    });

    it("disables quick edits when they would round a big number", async () => {
      render(<JwtView />);
      await userEvent.click(screen.getByRole("radio", { name: "Encode" }));
      paste("Payload JSON", '{"id":12345678901234567890}');
      expect(screen.getByRole("button", { name: "exp +1d" })).toBeDisabled();
    });

    it("starts from a template without a token and shows signing errors", async () => {
      sign.mockRejectedValue({ code: "signFailed", message: "RS256 needs a private key in PEM (-----BEGIN PRIVATE KEY-----)" });
      render(<JwtView />);
      await userEvent.click(screen.getByRole("radio", { name: "Encode" }));
      expect(screen.getByLabelText("Header JSON")).toHaveValue('{\n  "alg": "HS256",\n  "typ": "JWT"\n}');
      expect(JSON.parse((screen.getByLabelText("Payload JSON") as HTMLTextAreaElement).value)).toHaveProperty("sub");

      paste("Signing key", "oops");
      expect(await screen.findByRole("alert")).toHaveTextContent("needs a private key");
      expect(screen.getByRole("status")).toHaveTextContent("Cannot sign");
    });

    it("hands the signed token back to the decoder, verified with the signing secret", async () => {
      render(<JwtView />);
      await userEvent.click(screen.getByRole("radio", { name: "Encode" }));
      paste("Signing key", "s3cret");
      await screen.findByLabelText("Signed token text");

      await userEvent.click(screen.getByRole("radio", { name: "Decode" }));
      expect(screen.getByLabelText("Token text")).toHaveValue("new.signed.token");
      expect(screen.getByLabelText("Verification key")).toHaveValue("s3cret");
      await waitFor(() => expect(lastRequest()).toEqual({ token: "new.signed.token", key: { value: "s3cret", secretEncoding: "utf8" } }));
    });
  });

  it("decodes a token sent from another tool, even while encoding", async () => {
    render(<JwtView />);
    await userEvent.click(screen.getByRole("radio", { name: "Encode" }));
    act(() => sendToTool("jwt", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig"));
    expect(screen.getByRole("radio", { name: "Decode" })).toBeChecked();
    expect(screen.getByLabelText("Token text")).toHaveValue("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig");
  });
});
