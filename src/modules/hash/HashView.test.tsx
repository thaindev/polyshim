import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HashView from "./HashView";
import { runHash } from "./api";
import type { HashRequest } from "./model/types";

vi.mock("./api", async (importOriginal) => ({ ...(await importOriginal<typeof import("./api")>()), runHash: vi.fn() }));

const run = vi.mocked(runHash);
const lastRequest = (): HashRequest => run.mock.calls.at(-1)![0];
const SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const response = { bytes: 3, hmac: false, digests: [{ algorithm: "MD5", hex: "900150983cd24fb0d6963f7d28e17f72" }, { algorithm: "SHA-256", hex: SHA256 }] };

describe("HashView", () => {
  beforeEach(() => {
    run.mockReset();
    run.mockResolvedValue(response);
  });

  it("hashes typed text and lists every digest", async () => {
    render(<HashView />);
    fireEvent.change(screen.getByLabelText("Input text"), { target: { value: "abc" } });
    expect(await screen.findByText(SHA256)).toBeInTheDocument();
    expect(lastRequest()).toEqual({ source: "text", text: "abc", encoding: "utf8", key: null });
    expect(screen.getByRole("status")).toHaveTextContent("2 digests of 3 B");
  });

  it("switches the output format", async () => {
    render(<HashView />);
    fireEvent.change(screen.getByLabelText("Input text"), { target: { value: "abc" } });
    await screen.findByText(SHA256);
    await userEvent.click(screen.getByRole("radio", { name: "Base64" }));
    expect(screen.getByText("ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=")).toBeInTheDocument();
  });

  it("marks the digest that matches a pasted hash", async () => {
    render(<HashView />);
    fireEvent.change(screen.getByLabelText("Input text"), { target: { value: "abc" } });
    fireEvent.change(screen.getByLabelText("Expected hash"), { target: { value: SHA256.toUpperCase() } });
    const badge = await screen.findByText("Match");
    expect(badge.closest("dd")?.previousElementSibling).toHaveTextContent("SHA-256");
    // Said next to the field too, where the hash was pasted.
    expect(screen.getByText("✓ SHA-256")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Expected hash"), { target: { value: `SHA256 (abc.txt) = ${SHA256}` } });
    expect(screen.getByText("✓ SHA-256")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Expected hash"), { target: { value: "deadbeef" } });
    expect(screen.getByText("No digest matches")).toBeInTheDocument();
  });

  it("sends the HMAC key and labels HMACs", async () => {
    run.mockResolvedValue({ ...response, hmac: true });
    render(<HashView />);
    fireEvent.change(screen.getByLabelText("Input text"), { target: { value: "abc" } });
    fireEvent.change(screen.getByLabelText("HMAC key"), { target: { value: "k" } });
    expect(await screen.findByText("HMAC-SHA-256")).toBeInTheDocument();
    await waitFor(() => expect(lastRequest()).toMatchObject({ key: { text: "k", encoding: "utf8" } }));
  });

  it("hashes a chosen file", async () => {
    render(<HashView />);
    await userEvent.click(screen.getByRole("radio", { name: "File" }));
    const file = new File(["abc"], "abc.txt");
    await userEvent.upload(screen.getByLabelText("File to hash"), file);
    await waitFor(() => expect(lastRequest()).toMatchObject({ source: "file", name: "abc.txt" }));
    expect(within(screen.getByRole("region", { name: "Input" })).getByText("abc.txt")).toBeInTheDocument();
  });

  it("hashes a file dropped on the picker", async () => {
    render(<HashView />);
    await userEvent.click(screen.getByRole("radio", { name: "File" }));
    const file = new File(["abc"], "dropped.txt");
    const target = screen.getByText(/^Drop a file here/).parentElement!;
    fireEvent.drop(target, { dataTransfer: { files: [file], types: ["Files"] } });
    await waitFor(() => expect(lastRequest()).toMatchObject({ source: "file", name: "dropped.txt" }));
  });

  it("shows decoding errors", async () => {
    run.mockRejectedValue({ code: "invalidInput", message: "input: invalid hex: Odd number of digits" });
    render(<HashView />);
    fireEvent.change(screen.getByLabelText("Input text"), { target: { value: "abc" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("invalid hex");
  });
});
