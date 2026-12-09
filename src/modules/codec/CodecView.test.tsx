import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { onSendToTool } from "../../shared/lib/handoff";
import CodecView from "./CodecView";
import { runCodec } from "./api";
import type { CodecRequest } from "./model/types";

vi.mock("./api", () => ({ runCodec: vi.fn() }));

const run = vi.mocked(runCodec);
const lastRequest = (): CodecRequest => run.mock.calls.at(-1)![0];
const input = () => screen.getByLabelText("Input text");
const paste = (text: string) => fireEvent.change(input(), { target: { value: text } });
const format = (name: string) => screen.getByRole("radio", { name });

describe("CodecView", () => {
  beforeEach(() => {
    run.mockReset();
    run.mockResolvedValue({ output: "hello" });
  });

  it("starts decoding whatever is pasted, working out the format", async () => {
    render(<CodecView />);
    expect(format("Auto")).toBeChecked();
    expect(screen.getByRole("radio", { name: "Decode" })).toBeChecked();
    expect(screen.getByText(/the format is worked out/)).toBeInTheDocument();

    paste("aGVsbG8=");
    expect(screen.getByText("Detected")).toHaveTextContent("Detected Base64");
    await waitFor(() => expect(screen.getByLabelText("Output text")).toHaveValue("hello"));
    expect(lastRequest()).toEqual({ direction: "decode", format: { type: "base64", urlSafe: false, padding: true }, input: "aGVsbG8=" });
    expect(screen.getByRole("status")).toHaveTextContent("Decoded");

    paste("xin%20ch%C3%A0o");
    expect(screen.getByText("Detected")).toHaveTextContent("Detected URL");
    await waitFor(() => expect(lastRequest().format).toEqual({ type: "url", mode: "component" }));
  });

  it("says when it can't tell the format, and points a JWT to its tool", () => {
    render(<CodecView />);
    paste("just some words");
    expect(screen.getByText("Couldn't tell the format: pick one.")).toBeInTheDocument();
    paste("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig");
    expect(screen.getByText(/This is a JWT/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("A JWT: open it in the JWT tool");
    expect(run).not.toHaveBeenCalled();
  });

  it("opens a pasted JWT in the JWT tool", async () => {
    render(<CodecView />);
    const sent = vi.fn();
    const stop = onSendToTool(sent);
    paste("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig");
    await userEvent.click(screen.getByRole("button", { name: "Open in JWT" }));
    expect(sent).toHaveBeenCalledWith("jwt", true);
    stop();
  });

  it("decodes with a picked format, and shows backend errors", async () => {
    run.mockRejectedValue({ code: "invalidInput", message: "invalid base64: bad byte" });
    render(<CodecView />);
    await userEvent.click(format("Base64"));
    expect(screen.getByText(/standard and URL-safe/)).toBeInTheDocument();
    paste("@@");
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid base64"); // capitalized for display
  });

  it("swaps only an output of the current input; switching direction keeps the input", async () => {
    run.mockImplementation(async (req) => ({ output: `out(${req.input})` }));
    render(<CodecView />);
    const swap = () => screen.getByRole("button", { name: /use the output as input/ });
    await userEvent.click(format("Base64"));
    await userEvent.type(input(), "ab");
    await waitFor(() => expect(screen.getByLabelText("Output text")).toHaveValue("out(ab)"));

    await userEvent.type(input(), "c");
    expect(screen.getByRole("region", { name: "Output" })).toHaveAttribute("aria-busy", "true");
    expect(swap()).toBeDisabled();

    await userEvent.click(screen.getByRole("radio", { name: "Encode" }));
    expect(input()).toHaveValue("abc");
    await waitFor(() => expect(lastRequest()).toMatchObject({ direction: "encode", input: "abc" }));
    await waitFor(() => expect(swap()).toBeEnabled());
    await userEvent.click(swap());
    expect(screen.getByRole("radio", { name: "Decode" })).toBeChecked();
    expect(input()).toHaveValue("out(abc)");
  });

  it("encodes with the chosen format's options; Auto isn't offered there", async () => {
    render(<CodecView />);
    await userEvent.click(screen.getByRole("radio", { name: "Encode" }));
    expect(screen.queryByRole("radio", { name: "Auto" })).not.toBeInTheDocument();
    expect(format("Base64")).toBeChecked();
    expect(screen.getByRole("radiogroup", { name: "Base64 variant" })).toBeInTheDocument();

    await userEvent.click(format("Hex"));
    await userEvent.click(screen.getByRole("radio", { name: "UPPERCASE" }));
    await userEvent.selectOptions(screen.getByLabelText("Hex separator"), "space");
    await userEvent.type(input(), "hi");
    await waitFor(() => expect(lastRequest()).toEqual({ direction: "encode", format: { type: "hex", uppercase: true, separator: "space" }, input: "hi" }));
  });

  it("only URL keeps an option when decoding", async () => {
    render(<CodecView />);
    await userEvent.click(format("URL"));
    expect(screen.getByLabelText("URL mode")).toHaveValue("component");
    // Named by what is encoded; what it is for, and JavaScript's name, beside it.
    expect(screen.getByRole("option", { name: "One value (encodes : / ? & = too)" })).toBeInTheDocument();
    expect(screen.getByText(/after redirect_uri= · encodeURIComponent/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("URL mode"), "full");
    expect(screen.getByText(/A whole URL made valid .* · encodeURI$/)).toBeInTheDocument();
    await userEvent.click(format("Binary"));
    expect(screen.queryByText("Options")).not.toBeInTheDocument();
  });

  it("the swap button feeds the output back as input, in the format found", async () => {
    render(<CodecView />);
    paste("aGVsbG8=");
    await waitFor(() => expect(screen.getByLabelText("Output text")).toHaveValue("hello"));
    await userEvent.click(screen.getByRole("button", { name: /use the output as input/ }));
    expect(screen.getByRole("radio", { name: "Encode" })).toBeChecked();
    expect(format("Base64")).toBeChecked();
    expect(input()).toHaveValue("hello");
    await waitFor(() => expect(lastRequest().direction).toBe("encode"));
  });

  it("offers to decode again a result that is still encoded", async () => {
    run.mockImplementation(async (req) => ({ output: req.input === "https%253A%252F%252Fa.com" ? "https%3A%2F%2Fa.com" : "https://a.com" }));
    render(<CodecView />);
    paste("https%253A%252F%252Fa.com");
    await waitFor(() => expect(screen.getByRole("note")).toHaveTextContent("The result is still URL-encoded."));
    await userEvent.click(screen.getByRole("button", { name: /Decode again/ }));
    expect(input()).toHaveValue("https%3A%2F%2Fa.com");
    await waitFor(() => expect(screen.getByLabelText("Output text")).toHaveValue("https://a.com"));
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("shows bytes that aren't text: what they are, an image preview, and a hex dump", async () => {
    run.mockResolvedValue({
      output: "00000000  89 50 4e 47  |.PNG|\n",
      binary: { size: 70, mime: "image/png", kind: "PNG image", base64: "iVBORw0KGgo=", truncated: false },
    });
    render(<CodecView />);
    paste("data:image/png;base64,iVBORw0KGgo=");
    expect(await screen.findByLabelText("Hex dump")).toHaveValue("00000000  89 50 4e 47  |.PNG|\n");
    expect(screen.getByRole("img", { name: "Decoded PNG image" })).toHaveAttribute("src", "data:image/png;base64,iVBORw0KGgo=");
    expect(screen.getByText(/70 bytes · image\/png/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("PNG image · 70 bytes");
    // A dump isn't something to encode back.
    expect(screen.getByRole("button", { name: /use the output as input/ })).toBeDisabled();
  });
});
