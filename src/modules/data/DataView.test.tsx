import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { CodeEditorProps } from "../../shared/ui/code/CodeEditor";
import DataView from "./DataView";

// CodeMirror is covered by its own tests; a textarea keeps view tests simple.
vi.mock("../../shared/ui/code/CodeEditor", () => ({
  CodeEditor: (p: CodeEditorProps) => (
    <textarea aria-label={p.label} value={p.value} readOnly={!p.onChange} onChange={(e) => p.onChange?.(e.target.value)} />
  ),
}));

const paste = (text: string) => fireEvent.change(screen.getByLabelText("Input text"), { target: { value: text } });
const output = () => screen.getByLabelText("Output text");

describe("DataView", () => {
  it("converts JSON to YAML by default", async () => {
    render(<DataView />);
    paste('{"name":"polyshim","tags":["a"]}');
    await waitFor(() => expect(output()).toHaveValue("name: polyshim\ntags:\n  - a\n"));
    expect(screen.getByRole("status")).toHaveTextContent("JSON → YAML");
  });

  it("swaps direction, feeding the output back in", async () => {
    render(<DataView />);
    paste('{"a":1}');
    await waitFor(() => expect(output()).toHaveValue("a: 1\n"));
    await userEvent.click(screen.getByRole("button", { name: /Convert the output back|cannot be converted back/ }));
    expect(screen.getByLabelText("Input text")).toHaveValue("a: 1\n");
    expect(screen.getByRole("radio", { name: "YAML" , checked: true })).toBeInTheDocument();
    await waitFor(() => expect(output()).toHaveValue('{\n  "a": 1\n}'));
  });

  it("shows CSV and TypeScript options only when relevant", async () => {
    render(<DataView />);
    expect(screen.queryByLabelText("Delimiter")).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("radio", { name: "CSV" })[1]);
    expect(screen.getByLabelText("Delimiter")).toBeInTheDocument();
    paste('[{"id":1,"user":{"name":"Ann"}}]');
    await waitFor(() => expect(output()).toHaveValue("id,user.name\n1,Ann"));

    await userEvent.click(screen.getByRole("radio", { name: "TypeScript" }));
    fireEvent.change(screen.getByLabelText("Root type name"), { target: { value: "User" } });
    await waitFor(() => expect((output() as HTMLTextAreaElement).value).toContain("export type User = UserItem[];"));
    expect(screen.getByRole("button", { name: /Convert the output back|cannot be converted back/ })).toBeDisabled();
  });

  it("keeps from and to different, with visible labels", async () => {
    render(<DataView />);
    expect(screen.getByText("From")).toBeVisible();
    expect(screen.getByText("To")).toBeVisible();
    await userEvent.click(screen.getAllByRole("radio", { name: "YAML" })[0]);
    expect(screen.getAllByRole("radio", { name: "JSON" })[1]).toBeChecked();
  });

  it("explains parse errors", async () => {
    render(<DataView />);
    paste("{oops");
    expect(await screen.findByRole("alert")).toHaveTextContent(/^JSON: /);
    expect(screen.getByRole("status")).toHaveTextContent("Cannot convert");
  });

  it("offers the format the input plainly is", async () => {
    render(<DataView />);
    paste("name: polyshim\ntags:\n  - a");
    const offer = await screen.findByRole("note");
    expect(offer).toHaveTextContent("This looks like YAML, not JSON.");
    await userEvent.click(screen.getByRole("button", { name: "Read as YAML" }));
    expect(screen.getByRole("radiogroup", { name: "From" })).toHaveTextContent("YAML");
    await waitFor(() => expect(screen.queryByRole("note")).not.toBeInTheDocument());
    expect(screen.getByRole("radio", { name: "YAML", checked: true })).toBeInTheDocument();
  });

  it("counts the rows and columns of CSV", async () => {
    render(<DataView />);
    await userEvent.click(screen.getAllByRole("radio", { name: "CSV" })[1]);
    paste('[{"id":1,"name":"Ann"},{"id":2,"name":"Bob"}]');
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("2 rows · 2 columns"));
  });
});
