import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

// Tool commands are covered by module tests; here they never settle.
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: vi.fn(() => new Promise(() => {})),
}));

/** Field in the visible tool; hidden tools stay mounted with the same labels. */
const visibleField = (label: string) => screen.getAllByLabelText(label).find((el) => !el.closest("[hidden]"))!;

describe("App shell", () => {
  beforeEach(() => localStorage.clear());

  it("opens the first available tool by default", async () => {
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Scratch" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Scratch/ })).toHaveAttribute("aria-current", "page");
  });

  it("lists tools by group", () => {
    render(<App />);
    const crypto = screen.getByRole("region", { name: "Crypto" });
    expect(within(crypto).getByRole("button", { name: "Hash" })).toBeEnabled();
    expect(within(crypto).getByRole("button", { name: "JWT" })).toBeEnabled();
    expect(screen.getByRole("region", { name: "Encoding" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Generators" })).toBeInTheDocument();
  });

  it("filters tools from the search box", async () => {
    render(<App />);
    await userEvent.type(screen.getByLabelText("Search tools"), "json");
    expect(screen.getByRole("button", { name: "JSON" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "JSON ↔ YAML / CSV" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Encryption/ })).not.toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Search tools"));
    await userEvent.type(screen.getByLabelText("Search tools"), "zzz");
    expect(screen.getByText(/No tools match/)).toBeInTheDocument();
  });

  it("opens the first match on Enter and moves through tools with the arrow keys", async () => {
    render(<App />);
    const search = screen.getByLabelText("Search tools");
    await userEvent.type(search, "regex{Enter}");
    expect(screen.getByRole("button", { name: "Regex Tester" })).toHaveAttribute("aria-current", "page");
    expect(search).toHaveValue("");

    await userEvent.click(search);
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: "Scratch" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(screen.getByRole("button", { name: "Encryption" })).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(search).toHaveFocus();
  });

  it("focuses search on ⌘K", async () => {
    render(<App />);
    await userEvent.keyboard("{Meta>}k{/Meta}");
    expect(screen.getByLabelText("Search tools")).toHaveFocus();
  });

  it("switches and remembers the appearance", async () => {
    render(<App />);
    const appearance = screen.getByRole("radiogroup", { name: "Appearance" });
    expect(within(appearance).getByRole("radio", { name: "Dark" })).toBeChecked(); // default

    await userEvent.click(within(appearance).getByRole("radio", { name: "Light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("polyshim:theme")).toBe("light");

    await userEvent.click(within(appearance).getByRole("radio", { name: "System" }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("keeps each tool's data when switching between tools", async () => {
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: /Encryption/ }));
    await userEvent.type(await screen.findByLabelText("Passphrase"), "secret");

    await userEvent.click(screen.getByRole("button", { name: /Encode \/ Decode/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Encode / Decode" })).toBeInTheDocument();
    expect(screen.getByLabelText("Passphrase")).not.toBeVisible(); // still mounted, hidden
    await userEvent.type(visibleField("Input text"), "aGk=");

    await userEvent.click(screen.getByRole("button", { name: /Encryption/ }));
    expect(visibleField("Passphrase")).toHaveValue("secret");

    await userEvent.click(screen.getByRole("button", { name: /Encode \/ Decode/ }));
    expect(visibleField("Input text")).toHaveValue("aGk=");
  });

  it("ignores a remembered tool that no longer exists", async () => {
    localStorage.setItem("polyshim:lastTool", "removed-tool");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Scratch" })).toBeInTheDocument();
  });

  it("shows the keyboard shortcuts with ⌘/ or from the sidebar, the open tool's first", async () => {
    render(<App />);
    await screen.findByRole("heading", { level: 1, name: "Scratch" });
    await userEvent.keyboard("{Meta>}/{/Meta}");
    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(dialog).getAllByRole("heading", { level: 3 })[0]).toHaveTextContent("Scratch");
    expect(within(dialog).getByText("Other tools")).toBeInTheDocument();
    expect(within(dialog).getByText("New note")).toBeInTheDocument();
    await userEvent.keyboard("{Meta>}/{/Meta}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
