import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onSendToTool, sendToTool, useReceive } from "../../shared/lib/handoff";
import type { CodeEditorProps } from "../../shared/ui/code/CodeEditor";
import { PETSTORE_2, PETSTORE_3 } from "./model/fixtures";
import OpenApiView from "./OpenApiView";

// CodeMirror is covered by its own tests; a textarea keeps view tests simple.
vi.mock("../../shared/ui/code/CodeEditor", () => ({
  CodeEditor: (p: CodeEditorProps) => (
    <textarea aria-label={p.label} value={p.value} readOnly={!p.onChange} onChange={(e) => p.onChange?.(e.target.value)} />
  ),
}));

const paste = (doc: unknown) => fireEvent.change(screen.getByLabelText("Spec text"), { target: { value: typeof doc === "string" ? doc : JSON.stringify(doc) } });
const row = (name: RegExp) => screen.getByRole("button", { name });
const valueOf = (label: string) => (screen.getByLabelText(label) as HTMLTextAreaElement).value;

let stop: (() => void) | undefined;
afterEach(() => stop?.());

describe("OpenApiView", () => {
  it("lists the endpoints by tag, with the API's name, version and server", async () => {
    render(<OpenApiView />);
    paste(PETSTORE_3);
    await waitFor(() => expect(screen.getByRole("region", { name: "pets" })).toBeInTheDocument());
    expect(screen.getByRole("region", { name: "Endpoints" })).toHaveTextContent("Petstore 1.2.0");
    expect(within(screen.getByRole("region", { name: "pets" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["GET/petsList pets", "POST/pets"]);
    expect(within(screen.getByRole("region", { name: "default" })).getAllByRole("button")).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent("OpenAPI 3.0.3 · 4 endpoints");
    expect(screen.getByRole("status")).toHaveTextContent("https://api.example.com/v1");
  });

  it("finds endpoints by path, summary or tag", async () => {
    render(<OpenApiView />);
    paste(PETSTORE_3);
    await waitFor(() => expect(row(/GET\/health/)).toBeInTheDocument());
    await userEvent.type(screen.getByRole("searchbox", { name: "Search endpoints" }), "list");
    expect(screen.getAllByRole("button", { expanded: false }).map((b) => b.textContent)).toEqual(["GET/petsList pets"]);
    await userEvent.clear(screen.getByRole("searchbox", { name: "Search endpoints" }));
    await userEvent.type(screen.getByRole("searchbox", { name: "Search endpoints" }), "nothing");
    expect(screen.getByText("No endpoint matches “nothing”.")).toBeInTheDocument();
  });

  it("opens an endpoint: its parameters, body and responses as TypeScript", async () => {
    render(<OpenApiView />);
    paste(PETSTORE_3);
    await userEvent.click(await screen.findByRole("button", { name: /^GET\/pets/ }));
    const params = screen.getByRole("region", { name: "Parameters" });
    expect(within(params).getAllByRole("row").map((r) => r.textContent)).toEqual(["limitquerynumber", "X-Trace*headerstring"]);
    expect(valueOf("Response200 type")).toContain("type Response200 = Pet[];\n\ninterface Pet {");

    // One open at a time.
    await userEvent.click(row(/^POST\/pets/));
    expect(screen.queryByRole("region", { name: "Parameters" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Request body" })).toHaveTextContent("application/json");
    expect(valueOf("Body type")).toContain("type Body = Pet;");
  });

  it("sends an endpoint to cURL as a command, and an example to JSON", async () => {
    const sent: string[] = [];
    stop = onSendToTool((id) => sent.push(id));
    let curl = "";
    let json = "";
    function Receivers() {
      useReceive("curl", (t) => (curl = t));
      useReceive("json", (t) => (json = t));
      return null;
    }
    render(
      <>
        <OpenApiView />
        <Receivers />
      </>,
    );
    paste(PETSTORE_3);
    await userEvent.click(await screen.findByRole("button", { name: /^POST\/pets/ }));
    await userEvent.click(screen.getByRole("button", { name: "Open in cURL" }));
    expect(sent).toContain("curl");
    expect(curl).toContain("--data-raw '{\n  \"name\": \"Tom\"\n}'");
    await userEvent.click(within(screen.getByRole("region", { name: "Request body" })).getByRole("button", { name: /Example in JSON/ }));
    expect(json).toBe('{\n  "name": "Tom"\n}');
  });

  it("opens a spec sent from Notes, and saves the spec to Notes", async () => {
    const sent: string[] = [];
    stop = onSendToTool((id) => sent.push(id));
    render(<OpenApiView />);
    act(() => sendToTool("openapi", JSON.stringify(PETSTORE_3)));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("4 endpoints"));
    await userEvent.click(screen.getByRole("button", { name: "Save to Notes" }));
    expect(sent).toContain("notes");
  });

  it("reads Swagger 2 in YAML too, and says what is wrong with other text", async () => {
    render(<OpenApiView />);
    const { stringify } = await import("yaml");
    paste(stringify(PETSTORE_2));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Swagger 2.0 · 2 endpoints"));
    paste('{"name": "x"}');
    await waitFor(() => expect(screen.getByText(/Not an OpenAPI document/)).toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent("Cannot read the spec");
  });
});
