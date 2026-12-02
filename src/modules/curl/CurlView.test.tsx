import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { CodeEditorProps } from "../../shared/ui/code/CodeEditor";
import CurlView from "./CurlView";

// CodeMirror is covered by its own tests; a textarea keeps view tests simple.
vi.mock("../../shared/ui/code/CodeEditor", () => ({
  CodeEditor: (p: CodeEditorProps) => (
    <textarea aria-label={p.label} value={p.value} readOnly={!p.onChange} onChange={(e) => p.onChange?.(e.target.value)} />
  ),
}));

/** The command box (switching the left pane to it if the form is showing). */
const command = () => {
  if (!screen.queryByLabelText("Pasted command")) fireEvent.click(screen.getByRole("radio", { name: "Command" }));
  return screen.getByLabelText("Pasted command") as HTMLTextAreaElement;
};
/** Pastes into the command box: into an empty one, the form then shows. */
const paste = (text: string) => {
  const box = command();
  fireEvent.paste(box);
  fireEvent.change(box, { target: { value: text } });
};
/** Types into the command box without pasting: it stays in view. */
const typeCommand = (text: string) => fireEvent.change(command(), { target: { value: text } });
const form = () => {
  if (!screen.queryByRole("tablist")) fireEvent.click(screen.getByRole("radio", { name: "Request" }));
};
const tab = (name: RegExp) => {
  form();
  fireEvent.click(screen.getByRole("tab", { name }));
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const code = () => (screen.getByLabelText("Generated code") as HTMLTextAreaElement).value;
const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhbm4ifQ.sig";

describe("CurlView", () => {
  it("explains itself before a command is pasted", () => {
    render(<CurlView />);
    expect(screen.getByText(/Nothing is sent/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Generated code")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Paste a curl, fetch or PowerShell command");
  });

  it("shows the form after a paste, with each part in a tab, and the code beside it", () => {
    render(<CurlView />);
    paste(`curl 'https://api.example.com/users?page=2' -H 'Authorization: Bearer ${TOKEN}' -d 'name=Ann'`);
    expect(screen.queryByLabelText("Pasted command")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Method")).toHaveValue("POST");
    expect(screen.getByLabelText("URL")).toHaveValue("https://api.example.com/users?page=2");
    expect(code()).toContain('"Authorization": "Bearer ');
    expect(screen.getByRole("tab", { name: "Params 1" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Body Form" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Auth Bearer" })).toBeInTheDocument();

    expect(screen.getByRole("tab", { name: /Headers/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Header name 1")).toHaveValue("Authorization");
    expect(within(screen.getByLabelText("Headers added by curl")).getByText("application/x-www-form-urlencoded")).toBeInTheDocument();
    tab(/Params/);
    expect(screen.getByLabelText("Query name 1")).toHaveValue("page");
    tab(/Body/);
    expect(screen.getByLabelText("Field name 1")).toHaveValue("name");
    tab(/Auth/);
    expect(screen.getByLabelText("Token")).toHaveValue(TOKEN);
    expect(screen.getByLabelText("JWT payload")).toHaveValue('{\n  "sub": "ann"\n}');
    expect(screen.getByRole("status")).toHaveTextContent("POST api.example.com");
  });

  it("stays in the command box while a command is typed, until the form is picked", () => {
    render(<CurlView />);
    typeCommand("curl https://a.com");
    expect(screen.getByLabelText("Pasted command")).toBeInTheDocument();
    expect(code()).toContain('fetch("https://a.com", {');
    form();
    expect(screen.getByLabelText("URL")).toHaveValue("https://a.com");
  });

  it("rewrites the command and the code as the form is edited", async () => {
    render(<CurlView />);
    paste("curl https://a.com/x -H 'X-A: 1'");
    type("Header value 1", "2");
    expect(code()).toContain('"X-A": "2",');
    expect(command().value).toBe("curl https://a.com/x \\\n  -H 'X-A: 2'");

    form();
    await userEvent.selectOptions(screen.getByLabelText("Method"), "DELETE");
    tab(/Params/);
    await userEvent.click(screen.getByRole("button", { name: "Add query" }));
    type("Query name 1", "id");
    type("Query value 1", "7");
    expect(command().value).toBe("curl -X DELETE 'https://a.com/x?id=7' \\\n  -H 'X-A: 2'");

    tab(/Headers/);
    await userEvent.click(screen.getByRole("button", { name: "Remove X-A" }));
    tab(/Options/);
    await userEvent.click(screen.getByRole("checkbox", { name: /Follow redirects/ }));
    expect(screen.getByRole("tab", { name: "Options -L" })).toBeInTheDocument();
    expect(command().value).toBe("curl -X DELETE 'https://a.com/x?id=7' \\\n  -L");
  });

  it("moves between tabs with the arrow keys", () => {
    render(<CurlView />);
    paste("curl https://a.com");
    const headers = screen.getByRole("tab", { name: /Headers/ });
    fireEvent.keyDown(headers, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: /Body/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /Body/ })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("tab", { name: /Body/ }), { key: "ArrowLeft" });
    fireEvent.keyDown(headers, { key: "ArrowLeft" });
    fireEvent.keyDown(screen.getByRole("tab", { name: /Params/ }), { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: /Options/ })).toHaveAttribute("aria-selected", "true");
  });

  it("keeps the form while the URL is being retyped", () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'X-A: 1'");
    type("URL", "");
    expect(screen.getByLabelText("URL")).toHaveValue("");
    expect(screen.getByLabelText("Header value 1")).toHaveValue("1");
    type("URL", "https://b.com");
    expect(command().value).toBe("curl https://b.com \\\n  -H 'X-A: 1'");
  });

  it("removes browser headers in one click, keeping cookies and auth", async () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'sec-ch-ua: x' -H 'user-agent: Mozilla' -H 'cookie: s=1' -H 'authorization: Bearer t'");
    expect(screen.getByRole("tab", { name: "Headers 4" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove 2 browser headers" }));
    expect(command().value).toBe("curl https://a.com \\\n  -H 'cookie: s=1' \\\n  -H 'authorization: Bearer t'");
  });

  it("switches a header off without losing it, also through hand edits of the command", async () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'X-A: 1' -H 'X-B: 2'");
    await userEvent.click(screen.getByRole("checkbox", { name: "Send X-A" }));
    expect(code()).not.toContain("X-A");
    expect(screen.getByRole("status")).toHaveTextContent("1 header");
    expect(command().value).toBe("curl https://a.com \\\n  -H 'X-B: 2'");
    typeCommand("curl https://a.com -H 'X-B: 3'");
    form();
    expect(screen.getByLabelText("Header value 1")).toHaveValue("1");
    expect(screen.getByRole("checkbox", { name: "Send X-A" })).not.toBeChecked();
    expect(screen.getByLabelText("Header value 2")).toHaveValue("3");
    // A new command starts fresh.
    await userEvent.click(screen.getByRole("button", { name: /Clear/ }));
    paste("curl https://b.com -H 'X-C: 1'");
    expect(screen.queryByRole("checkbox", { name: "Send X-A" })).not.toBeInTheDocument();
  });

  it("folds a browser's headers into a group that can be switched off at once", async () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'sec-ch-ua: x' -H 'sec-fetch-mode: cors' -H 'user-agent: Mozilla' -H 'cookie: s=1'");
    expect(screen.getByLabelText("Header name 4")).toHaveValue("cookie");
    expect(screen.queryByLabelText("Header name 1")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Turn all off/ }));
    expect(command().value).toBe("curl https://a.com \\\n  -H 'cookie: s=1'");
    form();
    await userEvent.click(screen.getByRole("button", { name: /Browser headers/ }));
    expect(screen.getByRole("button", { name: /Browser headers/ })).toHaveTextContent("0 of 3 sent");
    expect(screen.getByRole("checkbox", { name: "Send sec-ch-ua" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: /Turn all on/ }));
    expect(command().value).toContain("-H 'user-agent: Mozilla'");
  });

  it("bulk-edits headers as text, # for ones switched off, pasting DevTools headers as they are", async () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'X-A: 1'");
    await userEvent.click(screen.getByRole("button", { name: /Bulk edit/ }));
    expect(screen.getByLabelText("Headers as text")).toHaveValue("X-A: 1");
    type("Headers as text", ":authority: a.com\naccept: */*\n# x-a: 1\ncookie: s=1");
    expect(command().value).toBe("curl https://a.com \\\n  -H 'accept: */*' \\\n  -H 'cookie: s=1'");
    form();
    // Bulk mode ends with the tab; back as a list, the switched-off row is there.
    expect(screen.getByRole("checkbox", { name: "Send x-a" })).not.toBeChecked();
  });

  it("bulk-edits query parameters", async () => {
    render(<CurlView />);
    paste("curl 'https://a.com/s?q=a%20b'");
    tab(/Params/);
    await userEvent.click(screen.getByRole("button", { name: /Bulk edit/ }));
    expect(screen.getByLabelText("Query parameters as text")).toHaveValue("q: a b");
    type("Query parameters as text", "q: a b\npage: 2");
    await userEvent.click(screen.getByRole("button", { name: /Edit as list/ }));
    expect(screen.getByLabelText("Query value 2")).toHaveValue("2");
    expect(command().value).toBe("curl 'https://a.com/s?q=a%20b&page=2'");
  });

  it("suggests header names, and values for headers that take well-known ones", () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'Content-Type: text/plain' -H 'X-A: 1'");
    const list = (label: string) => document.getElementById(screen.getByLabelText(label).getAttribute("list")!);
    expect(list("Header name 2")?.querySelector('option[value="Authorization"]')).not.toBeNull();
    expect(list("Header value 1")?.querySelector('option[value="application/json"]')).not.toBeNull();
    expect(screen.getByLabelText("Header value 2")).not.toHaveAttribute("list");
  });

  it("starts from an example or the clipboard", async () => {
    render(<CurlView />);
    await userEvent.click(screen.getByRole("button", { name: "POST JSON" }));
    expect(screen.getByRole("tab", { name: "Body JSON" })).toBeInTheDocument();
    expect(code()).toContain('"item": "book"');

    await userEvent.click(screen.getByRole("button", { name: /Clear/ }));
    const readText = vi.fn().mockResolvedValue("curl https://b.com -H 'X-B: 1'");
    Object.defineProperty(navigator, "clipboard", { value: { readText }, configurable: true });
    await userEvent.click(screen.getByRole("button", { name: /Paste from clipboard/ }));
    expect(screen.getByLabelText("Header name 1")).toHaveValue("X-B");

    await userEvent.click(screen.getByRole("button", { name: /Clear/ }));
    readText.mockRejectedValue(new Error("denied"));
    await userEvent.click(screen.getByRole("button", { name: /Paste from clipboard/ }));
    expect(screen.getByText(/press ⌘V in the command box/)).toBeInTheDocument();
    expect(screen.getByLabelText("Pasted command")).toHaveFocus();
  });

  it("wraps code lines or not, and copies with ⇧⌘C", async () => {
    localStorage.removeItem("polyshim:curl:wrap");
    render(<CurlView />);
    paste("curl https://a.com");
    const wrap = screen.getByRole("button", { name: "Wrap long lines" });
    expect(wrap).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(wrap);
    expect(wrap).toHaveAttribute("aria-pressed", "false");
    expect(localStorage.getItem("polyshim:curl:wrap")).toBe("off");
    localStorage.removeItem("polyshim:curl:wrap");

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fireEvent.keyDown(window, { key: "C", metaKey: true, shiftKey: true });
    expect(writeText).toHaveBeenCalledWith(code());
  });

  it("hides secrets in the code, reading them from environment variables", async () => {
    localStorage.removeItem("polyshim:curl:hide-secrets");
    render(<CurlView />);
    paste("curl https://a.com -H 'X-A: 1'");
    expect(screen.getByRole("button", { name: "Hide secrets" })).toBeDisabled();
    typeCommand("curl https://a.com -H 'Authorization: Bearer abc'");
    await userEvent.click(screen.getByRole("button", { name: "Hide secrets" }));
    expect(code()).toContain('"Authorization": "Bearer " + process.env.TOKEN,');
    expect(code()).not.toContain("abc");
    // The command box keeps the real values: only the code hides them.
    expect(command().value).toContain("Bearer abc");
    await userEvent.click(screen.getByRole("button", { name: "Hide secrets" }));
    expect(code()).toContain("Bearer abc");
    localStorage.removeItem("polyshim:curl:hide-secrets");
  });

  it("edits the cookies of a Cookie header one by one", async () => {
    render(<CurlView />);
    paste("curl https://a.com -b 'sid=1; theme=dark'");
    await userEvent.click(screen.getByRole("button", { name: /Cookies/ }));
    expect(screen.getByLabelText("Cookie name 2")).toHaveValue("theme");
    type("Cookie value 2", "light");
    await userEvent.click(screen.getByRole("button", { name: "Remove sid" }));
    expect(command().value).toBe("curl https://a.com \\\n  -H 'Cookie: theme=light'");
  });

  it("sets a timeout as -m, keeping what is typed", () => {
    render(<CurlView />);
    paste("curl https://a.com");
    tab(/Options/);
    const field = screen.getByLabelText("Timeout (--max-time)");
    type("Timeout (--max-time)", "2.");
    expect(field).toHaveValue("2.");
    type("Timeout (--max-time)", "2.5");
    expect(screen.getByRole("tab", { name: "Options -m 2.5" })).toBeInTheDocument();
    expect(code()).toContain("signal: AbortSignal.timeout(2500),");
    type("Timeout (--max-time)", "soon");
    expect(screen.getByText(/A number of seconds above 0/)).toBeInTheDocument();
    type("Timeout (--max-time)", "");
    expect(command().value).toBe("curl https://a.com");
  });

  it("undoes and redoes form edits, removals and Clear", async () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'X-A: 1' -H 'X-B: 2'");
    expect(screen.getByRole("button", { name: "Undo" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Remove X-A" }));
    expect(screen.queryByLabelText("Header value 2")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByLabelText("Header value 1")).toHaveValue("1");
    await userEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.getByLabelText("Header value 1")).toHaveValue("2");
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: /Clear/ }));
    expect(screen.getByText("Command cleared.")).toBeInTheDocument();
    await userEvent.click(within(screen.getByText("Command cleared.")).getByRole("button", { name: "Undo" }));
    expect(command().value).toBe("curl https://a.com \\\n  -H 'X-B: 2'");
  });

  it("keeps folds open through undo", async () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'X-A: 1' -H 'sec-ch-ua: x' -H 'sec-fetch-mode: cors' -H 'sec-fetch-site: none' -H 'user-agent: Mozilla' -b 's=1; t=2'");
    await userEvent.click(screen.getByRole("button", { name: /Browser headers/ }));
    await userEvent.click(screen.getByRole("button", { name: /Cookies/ }));
    await userEvent.click(screen.getByRole("button", { name: "Remove sec-ch-ua" }));
    // A row removed above the cookie header leaves its cookies open.
    await userEvent.click(screen.getByRole("button", { name: "Remove X-A" }));
    expect(screen.getByRole("button", { name: /Cookies/ })).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(screen.getByRole("button", { name: "Remove s" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("button", { name: /Browser headers/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: /Cookies/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Cookie name 1")).toHaveValue("s");
  });

  it("restores bulk text on undo", async () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'X-A: 1'");
    await userEvent.click(screen.getByRole("button", { name: /Bulk edit/ }));
    type("Headers as text", "X-A: 1\nX-B: 2");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByLabelText("Headers as text")).toHaveValue("X-A: 1");
  });

  it("merges typing into one step, and takes ⌘Z / ⇧⌘Z outside text fields", async () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'X-A: 1'");
    type("Header value 1", "12");
    type("Header value 1", "123");
    // ⌘Z in a text field is left to the field.
    fireEvent.keyDown(screen.getByLabelText("Header value 1"), { key: "z", metaKey: true });
    expect(screen.getByLabelText("Header value 1")).toHaveValue("123");
    fireEvent.keyDown(document.body, { key: "z", metaKey: true });
    expect(screen.getByLabelText("Header value 1")).toHaveValue("1");
    fireEvent.keyDown(document.body, { key: "z", metaKey: true, shiftKey: true });
    expect(screen.getByLabelText("Header value 1")).toHaveValue("123");
  });

  it("edits auth by type: bearer in the header, basic as -u", async () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'X-A: 1'");
    tab(/Auth/);
    expect(screen.getByRole("radio", { name: "None" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Bearer" }));
    type("Token", "abc");
    expect(command().value).toBe("curl https://a.com \\\n  -H 'X-A: 1' \\\n  -H 'Authorization: Bearer abc'");
    tab(/Auth/);
    await userEvent.click(screen.getByRole("radio", { name: "Basic" }));
    type("User", "ann");
    type("Password", "pw");
    expect(command().value).toBe("curl https://a.com \\\n  -H 'X-A: 1' \\\n  -u ann:pw");
    tab(/Auth/);
    await userEvent.click(screen.getByRole("radio", { name: "None" }));
    expect(command().value).toBe("curl https://a.com \\\n  -H 'X-A: 1'");
  });

  it("edits the body by type: picking one makes a GET a POST, and JSON can be indented", async () => {
    render(<CurlView />);
    paste("curl https://a.com");
    tab(/Body/);
    expect(screen.getByRole("radio", { name: "None" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "JSON" }));
    expect(screen.getByLabelText("Method")).toHaveValue("POST");
    type("Request body", '{"a":1}');
    await userEvent.click(screen.getByRole("button", { name: "Format JSON" }));
    expect(screen.getByLabelText("Request body")).toHaveValue('{\n  "a": 1\n}');
    expect(command().value).toContain("-H 'Content-Type: application/json'");
    tab(/Body/);
    await userEvent.click(screen.getByRole("radio", { name: "None" }));
    expect(screen.queryByLabelText("Request body")).not.toBeInTheDocument();
    expect(command().value).toBe("curl -X POST https://a.com");
  });

  it("shows a form body as decoded fields and edits one", async () => {
    render(<CurlView />);
    paste("curl https://id.example.com/token -d 'grant_type=password&password=SP%400123'");
    tab(/Body/);
    expect(screen.getByRole("radio", { name: "Form" })).toBeChecked();
    expect(screen.getByLabelText("Field name 2")).toHaveValue("password");
    expect(screen.getByLabelText("Field value 2")).toHaveValue("SP@0123");
    type("Field value 1", "client_credentials");
    await userEvent.click(screen.getByRole("button", { name: "Add field" }));
    type("Field name 3", "scope");
    type("Field value 3", "openid email");
    expect(command().value).toContain("--data-raw 'grant_type=client_credentials&password=SP%400123&scope=openid+email'");
  });

  it("generates code in the chosen language, and remembers it", async () => {
    localStorage.removeItem("polyshim:curl:target");
    const { unmount } = render(<CurlView />);
    paste("curl https://a.com/x -H 'X-A: 1'");
    expect(code()).toBe(
      'const response = await fetch("https://a.com/x", {\n  headers: {\n    "X-A": "1",\n  },\n  redirect: "manual", // curl without -L: redirects are not followed\n});\nconsole.log(response.status, await response.text());\n',
    );
    await userEvent.selectOptions(screen.getByLabelText("Language"), "python");
    expect(code()).toMatch(/^import requests\n\nresponse = requests\.get\(/);
    unmount();

    render(<CurlView />);
    paste("curl https://a.com/x");
    expect(code()).toMatch(/^import requests/);
    localStorage.removeItem("polyshim:curl:target");
  });

  it("keeps the last readable request, locked, while the command is mid-edit", () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'X-A: 1'");
    typeCommand("curl https://a.com -H 'X-A: 1' -H 'X-B: 2");
    expect(screen.getByRole("alert")).toHaveTextContent("A single quote (') is never closed. Showing the last command that could be read.");
    form();
    expect(screen.getByLabelText("Header value 1")).toHaveValue("1");
    expect(screen.getByLabelText("Header value 1").closest("[inert]")).not.toBeNull();
    typeCommand("curl https://a.com -H 'X-A: 1' -H 'X-B: 2'");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    form();
    expect(screen.getByLabelText("Header value 2")).toHaveValue("2");
  });

  it("starts over in the command box when cleared", async () => {
    render(<CurlView />);
    paste("curl https://a.com");
    await userEvent.click(screen.getByRole("button", { name: /Clear/ }));
    expect(screen.getByLabelText("Pasted command")).toHaveValue("");
    typeCommand("curl https://b.com");
    expect(screen.getByLabelText("Pasted command")).toBeInTheDocument();
  });

  it("explains what it cannot read or carry over", () => {
    render(<CurlView />);
    paste("curl 'https://a.com");
    expect(screen.getByRole("alert")).toHaveTextContent("A single quote (') is never closed.");
    expect(screen.getByRole("status")).toHaveTextContent("Cannot read the command");

    typeCommand("curl -x http://proxy:3128 https://a.com");
    form();
    expect(within(screen.getByLabelText("Notes")).getByText(/Proxy http:\/\/proxy:3128 is not carried over/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 note");
  });

  it("edits an Authorization header of another scheme as written", () => {
    render(<CurlView />);
    paste("curl https://a.com -H 'Authorization: Token abc'");
    tab(/Auth/);
    expect(screen.getByRole("radio", { name: "Custom" })).toBeChecked();
    type("Authorization", "Token xyz");
    expect(command().value).toBe("curl https://a.com \\\n  -H 'Authorization: Token xyz'");
  });

  it("shows a multipart body read-only, and its parts in the status", () => {
    render(<CurlView />);
    paste("curl https://a.com/up -F name=Ann -F 'doc=@a.pdf;type=application/pdf'");
    expect(screen.getByRole("tab", { name: "Body Multipart" })).toBeInTheDocument();
    tab(/Body/);
    const fields = within(screen.getByLabelText("Form fields"));
    expect(fields.getByText("file a.pdf")).toBeInTheDocument();
    expect(fields.getByText("application/pdf")).toBeInTheDocument();
    expect(screen.getByText(/Multipart fields are edited in the command/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("multipart form");
  });

  it("edits a text body, keeps an unusual method, and sets -k", async () => {
    render(<CurlView />);
    paste("curl -X PURGE https://a.com -H 'Content-Type: application/xml' -d '<a/>'");
    expect(screen.getByLabelText("Method")).toHaveValue("PURGE");
    tab(/Body/);
    expect(screen.getByRole("radio", { name: "Text" })).toBeChecked();
    type("Request body", "<b/>");
    expect(screen.queryByRole("button", { name: "Format JSON" })).not.toBeInTheDocument();
    tab(/Options/);
    await userEvent.click(screen.getByRole("checkbox", { name: /Skip TLS/ }));
    expect(command().value).toBe("curl -X PURGE https://a.com \\\n  -H 'Content-Type: application/xml' \\\n  --data-raw '<b/>' \\\n  -k");
  });

  it("adds a header and a cookie from empty rows", async () => {
    render(<CurlView />);
    paste("curl https://a.com -b 's=1'");
    await userEvent.click(screen.getByRole("button", { name: "Add header" }));
    type("Header name 2", "X-New");
    type("Header value 2", "v");
    await userEvent.click(screen.getByRole("button", { name: /Cookies/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add cookie" }));
    type("Cookie name 2", "t");
    type("Cookie value 2", "2");
    expect(command().value).toBe("curl https://a.com \\\n  -H 'Cookie: s=1; t=2' \\\n  -H 'X-New: v'");
  });

  it("says when the clipboard is empty", async () => {
    render(<CurlView />);
    Object.defineProperty(navigator, "clipboard", { value: { readText: vi.fn().mockResolvedValue("") }, configurable: true });
    await userEvent.click(screen.getByRole("button", { name: /Paste from clipboard/ }));
    expect(screen.getByText("The clipboard is empty.")).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't read/)).not.toBeInTheDocument();
    Object.defineProperty(navigator, "clipboard", { value: { readText: vi.fn().mockResolvedValue("   ") }, configurable: true });
    await userEvent.click(screen.getByRole("button", { name: /Paste from clipboard/ }));
    expect(screen.getByText("The clipboard is empty.")).toBeInTheDocument();
  });

  it("reads a pasted fetch call or PowerShell command; editing the form rewrites it as curl", () => {
    render(<CurlView />);
    paste(`fetch("https://a.com/x", {\n  "headers": { "x-a": "1" },\n  "body": null,\n  "method": "DELETE"\n});`);
    expect(screen.getByLabelText("Method")).toHaveValue("DELETE");
    expect(screen.getByLabelText("Header value 1")).toHaveValue("1");
    expect(screen.getByRole("status")).toHaveTextContent("Read as fetch");
    // The pasted text stays until the form is edited.
    expect(command().value).toMatch(/^fetch\(/);
    form();
    type("Header value 1", "2");
    expect(command().value).toBe("curl -X DELETE https://a.com/x \\\n  -H 'x-a: 2' \\\n  -L");
    expect(screen.getByRole("status")).not.toHaveTextContent("Read as");

    typeCommand("");
    paste(`Invoke-WebRequest -UseBasicParsing -Uri "https://b.com/y" \`\n-Headers @{\n  "accept"="*/*"\n}`);
    expect(screen.getByLabelText("URL")).toHaveValue("https://b.com/y");
    expect(screen.getByRole("status")).toHaveTextContent("Read as PowerShell");
  });

  it("explains what isn't a command it reads", () => {
    render(<CurlView />);
    paste("wget https://a.com");
    expect(screen.getByRole("alert")).toHaveTextContent("paste a curl command, a fetch call or an Invoke-WebRequest");
  });

  it("flags a URL that took in words after a misplaced quote", () => {
    render(<CurlView />);
    typeCommand("curl 'https://api.example.com -H 'x: 1");
    expect(screen.getByRole("note")).toHaveTextContent("The URL has spaces in it");
    expect(screen.getByRole("status")).toHaveTextContent("URL has spaces");
    typeCommand("curl 'https://api.example.com' -H 'x: 1'");
    expect(screen.queryByText(/The URL has spaces/)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 header sent");
  });
});
