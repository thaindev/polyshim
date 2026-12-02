import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EncryptionView from "./EncryptionView";
import { runEncryption } from "./api";
import type { CryptoRequest } from "./model/types";

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  runEncryption: vi.fn(),
}));

const run = vi.mocked(runEncryption);
const lastRequest = (): CryptoRequest => run.mock.calls.at(-1)![0];
/** The backend answers in hex (the view shows it in the chosen encoding). */
const hex = (text: string) => [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, "0")).join("");

describe("EncryptionView", () => {
  beforeEach(() => {
    run.mockReset();
    run.mockResolvedValue({ output: hex("hello world"), ivHex: "cafebabefacedbaddecaf888", saltHex: null });
  });

  it("starts in CryptoJS format, asking only for the passphrase", () => {
    render(<EncryptionView />);
    expect(screen.getByLabelText("Format")).toHaveValue("cryptojs");
    expect(screen.getByLabelText("Passphrase")).toBeInTheDocument();
    for (const hidden of ["Algorithm", "Mode", "KDF", "Salt", "IV", "AAD", "Key source"]) {
      expect(screen.queryByLabelText(hidden)).not.toBeInTheDocument();
    }
    expect(screen.getByText("Details")).toBeInTheDocument();
    expect(screen.getByText(/EVP_BytesToKey/)).toBeInTheDocument();
  });

  it("asks for a raw key and AAD in the Node.js GCM format", async () => {
    render(<EncryptionView />);
    await userEvent.selectOptions(screen.getByLabelText("Format"), "node-gcm");

    expect(screen.getByLabelText("Key")).toBeInTheDocument();
    expect(screen.getByLabelText("AAD")).toBeInTheDocument();
    expect(screen.queryByLabelText("Passphrase")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Mode")).not.toBeInTheDocument();
  });

  it("custom exposes every setting, starting from the previous format", async () => {
    render(<EncryptionView />);
    await userEvent.selectOptions(screen.getByLabelText("Format"), "node-gcm");
    await userEvent.selectOptions(screen.getByLabelText("Format"), "custom");

    expect(screen.getByLabelText("Algorithm")).toHaveValue("aes-256");
    expect(screen.getByLabelText("Mode")).toHaveValue("gcm");
    expect(screen.getByRole("radio", { name: "Raw key" })).toBeChecked();
    expect(screen.queryByText("Details")).not.toBeInTheDocument();

    // Format stays custom while editing.
    await userEvent.selectOptions(screen.getByLabelText("Mode"), "ctr");
    expect(screen.getByLabelText("Format")).toHaveValue("custom");
  });

  it("does nothing until key and input are provided", async () => {
    render(<EncryptionView />);
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for input");
    await userEvent.type(screen.getByLabelText("Input text"), "abc");
    await new Promise((r) => setTimeout(r, 400));
    expect(run).not.toHaveBeenCalled();
  });

  it("decrypts once the form settles and shows the result", async () => {
    render(<EncryptionView />);
    await userEvent.type(screen.getByLabelText("Passphrase"), "secret");
    await userEvent.type(screen.getByLabelText("Input text"), "U2FsdGVkX1");

    await waitFor(() => expect(screen.getByLabelText("Output text")).toHaveValue("hello world"));
    expect(run).toHaveBeenCalledTimes(1); // debounced: one call for the whole typing burst
    expect(lastRequest()).toMatchObject({
      direction: "decrypt",
      cipher: { type: "aes", keySize: 256, mode: "cbc" },
      key: { type: "passphrase", passphrase: "secret", kdf: { type: "openssl" } },
      input: { value: "U2FsdGVkX1", encoding: "base64" },
      outputEncoding: "hex",
    });
    expect(screen.getByRole("status")).toHaveTextContent("Decrypted");
  });

  it("shows backend errors in the output pane", async () => {
    run.mockRejectedValue({ code: "badPadding", message: "bad padding: usually a wrong key or IV" });
    render(<EncryptionView />);
    await userEvent.type(screen.getByLabelText("Passphrase"), "wrong");
    await userEvent.type(screen.getByLabelText("Input text"), "x");

    // CryptoJS: the passphrase makes both key and IV, so a bad padding means a wrong passphrase.
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong passphrase, or this isn't CryptoJS / OpenSSL data.");
    expect(screen.getByRole("status")).toHaveTextContent("Failed");
  });

  it("in custom, shows fields relevant to the chosen cipher and key source", async () => {
    render(<EncryptionView />);
    await userEvent.selectOptions(screen.getByLabelText("Format"), "custom");
    expect(screen.getByLabelText("KDF")).toHaveValue("openssl");
    // OpenSSL KDF: salt and IV come from the data; CBC has no AAD.
    expect(screen.queryByLabelText("Salt")).not.toBeInTheDocument();
    expect(screen.queryByText(/Prepended to ciphertext/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("AAD")).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("KDF"), "pbkdf2");
    expect(screen.getByLabelText("Salt")).toBeInTheDocument();
    expect(screen.getByText(/Prepended to ciphertext/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Raw key" }));
    expect(screen.queryByLabelText("KDF")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Key")).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Mode"), "gcm");
    expect(screen.getByLabelText("AAD")).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Mode"), "ecb");
    expect(screen.queryByLabelText("AAD")).not.toBeInTheDocument();
    expect(screen.queryByText(/Prepended to ciphertext/)).not.toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("ECB");

    await userEvent.selectOptions(screen.getByLabelText("Algorithm"), "chacha20-poly1305");
    expect(screen.queryByLabelText("Mode")).not.toBeInTheDocument();
  });

  it("the swap button feeds the output back as input", async () => {
    render(<EncryptionView />);
    await userEvent.type(screen.getByLabelText("Passphrase"), "secret");
    await userEvent.type(screen.getByLabelText("Input text"), "ct");
    await waitFor(() => expect(screen.getByLabelText("Output text")).toHaveValue("hello world"));

    await userEvent.click(screen.getByRole("button", { name: /use the output as input/ }));
    expect(screen.getByRole("radio", { name: "Encrypt" })).toBeChecked();
    expect(screen.getByLabelText("Input text")).toHaveValue("hello world");
    expect(screen.getByLabelText("Input encoding")).toHaveValue("utf8");
    await waitFor(() => expect(lastRequest().direction).toBe("encrypt"));
  });

  it("switching direction only changes the direction, never the input", async () => {
    render(<EncryptionView />);
    await userEvent.type(screen.getByLabelText("Passphrase"), "secret");
    await userEvent.type(screen.getByLabelText("Input text"), "my plaintext"); // typed while in Decrypt
    await waitFor(() => expect(screen.getByLabelText("Output text")).toHaveValue("hello world"));

    await userEvent.click(screen.getByRole("radio", { name: "Encrypt" }));
    expect(screen.getByLabelText("Input text")).toHaveValue("my plaintext");
    expect(screen.getByLabelText("Input encoding")).toHaveValue("utf8");
    await waitFor(() => expect(lastRequest()).toMatchObject({ direction: "encrypt", input: { value: "my plaintext" } }));
  });

  it("disables the swap button until there is an output", async () => {
    render(<EncryptionView />);
    await userEvent.type(screen.getByLabelText("Input text"), "my plaintext"); // no passphrase: nothing runs
    expect(screen.getByRole("button", { name: /use the output as input/ })).toBeDisabled();
  });

  it("never feeds back the output of an older input", async () => {
    run.mockImplementation(async (req) => ({ output: hex(`out(${req.input.value})`), ivHex: null, saltHex: null }));
    render(<EncryptionView />);
    await userEvent.type(screen.getByLabelText("Passphrase"), "secret");
    await userEvent.type(screen.getByLabelText("Input text"), "ab");
    await waitFor(() => expect(screen.getByLabelText("Output text")).toHaveValue("out(ab)"));

    await userEvent.type(screen.getByLabelText("Input text"), "c"); // before "abc" settles
    expect(screen.getByRole("status")).toHaveTextContent("Working…");
    expect(screen.getByRole("button", { name: /use the output as input/ })).toBeDisabled();
    await waitFor(() => expect(screen.getByLabelText("Output text")).toHaveValue("out(abc)"));
    await userEvent.click(screen.getByRole("button", { name: /use the output as input/ }));
    expect(screen.getByLabelText("Input text")).toHaveValue("out(abc)");
  });

  it("shows a generated salt the output does not carry, copyable", async () => {
    run.mockResolvedValue({ output: hex("CT"), ivHex: "aabbcc", saltHex: "0011223344" });
    render(<EncryptionView />);
    await userEvent.click(screen.getByRole("radio", { name: "Encrypt" }));
    await userEvent.selectOptions(screen.getByLabelText("Format"), "custom");
    await userEvent.selectOptions(screen.getByLabelText("KDF"), "pbkdf2");
    await userEvent.type(screen.getByLabelText("Passphrase"), "pw");
    await userEvent.type(screen.getByLabelText("Input text"), "hi");

    const generated = within(await screen.findByRole("region", { name: "Generated values" }));
    expect(generated.getByText("0011223344")).toBeInTheDocument();
    expect(generated.getByRole("button", { name: "Copy Salt" })).toBeInTheDocument();
    expect(generated.queryByText("aabbcc")).not.toBeInTheDocument(); // the IV is prepended to the output
  });

  it("shows and hides the passphrase", async () => {
    render(<EncryptionView />);
    const field = screen.getByLabelText("Passphrase");
    expect(field).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show passphrase" }));
    expect(field).toHaveAttribute("type", "text");
    await userEvent.click(screen.getByRole("button", { name: "Hide passphrase" }));
    expect(field).toHaveAttribute("type", "password");
  });

  it("flags a raw key with the wrong length", async () => {
    render(<EncryptionView />);
    await userEvent.selectOptions(screen.getByLabelText("Format"), "node-gcm");
    await userEvent.type(screen.getByLabelText("Key"), "00ff");
    expect(screen.getByText("2 / 32 bytes")).toBeInTheDocument();
  });

  it("shows the output in another encoding without running again", async () => {
    render(<EncryptionView />);
    await userEvent.type(screen.getByLabelText("Passphrase"), "secret");
    await userEvent.type(screen.getByLabelText("Input text"), "ct");
    await waitFor(() => expect(screen.getByLabelText("Output text")).toHaveValue("hello world"));
    await userEvent.selectOptions(screen.getByLabelText("Output encoding"), "base64");
    expect(screen.getByLabelText("Output text")).toHaveValue("aGVsbG8gd29ybGQ=");
    await new Promise((r) => setTimeout(r, 400));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("doesn't repeat a generated salt in the status bar", async () => {
    run.mockResolvedValue({ output: hex("CT"), ivHex: "aabbcc", saltHex: "0011223344" });
    render(<EncryptionView />);
    await userEvent.click(screen.getByRole("radio", { name: "Encrypt" }));
    await userEvent.selectOptions(screen.getByLabelText("Format"), "custom");
    await userEvent.selectOptions(screen.getByLabelText("KDF"), "pbkdf2");
    await userEvent.type(screen.getByLabelText("Passphrase"), "pw");
    await userEvent.type(screen.getByLabelText("Input text"), "hi");
    await screen.findByRole("region", { name: "Generated values" });
    expect(screen.getByRole("status")).not.toHaveTextContent("0011223344");
    expect(screen.getByRole("status")).toHaveTextContent("IV aabbcc"); // prepended: only here
  });

  it("groups the digits of KDF costs, editing them plain", async () => {
    render(<EncryptionView />);
    await userEvent.selectOptions(screen.getByLabelText("Format"), "custom");
    await userEvent.selectOptions(screen.getByLabelText("KDF"), "pbkdf2");
    const iterations = screen.getByLabelText("Iterations");
    expect(iterations).toHaveValue("600,000");
    await userEvent.click(iterations);
    expect(iterations).toHaveValue("600000");
    await userEvent.clear(iterations);
    await userEvent.type(iterations, "1,000,000");
    await userEvent.tab();
    expect(iterations).toHaveValue("1,000,000");
  });

  it("offers the CryptoJS format for data that is plainly CryptoJS", async () => {
    render(<EncryptionView />);
    await userEvent.selectOptions(screen.getByLabelText("Format"), "node-gcm");
    await userEvent.type(screen.getByLabelText("Input text"), "U2FsdGVkX1+abc");
    const offer = screen.getByRole("note");
    expect(offer).toHaveTextContent("This looks like CryptoJS / OpenSSL data (base64");
    await userEvent.click(within(offer).getByRole("button", { name: "Use CryptoJS format" }));
    expect(screen.getByLabelText("Format")).toHaveValue("cryptojs");
    expect(screen.getByLabelText("Passphrase")).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});
