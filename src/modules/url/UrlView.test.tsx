import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import UrlView from "./UrlView";
import { onSendToTool, sendToTool, useReceive } from "../../shared/lib/handoff";

const URL_IN = "https://sso.example.com/auth?client_id=web&redirect_uri=https%3A%2F%2Fapp.example.com%2Fcb%3Fx%3D1#access_token=abc&expires_in=300";
const paste = (text: string) => fireEvent.change(screen.getByLabelText("URL to parse"), { target: { value: text } });
const resultUrl = () => within(screen.getByRole("region", { name: "Result URL" })).getByText(/^https?:/).textContent;

describe("UrlView", () => {
  it("shows parts and decoded query and fragment parameters", () => {
    render(<UrlView />);
    paste(URL_IN);
    const parts = within(screen.getByRole("region", { name: "Parts" }));
    expect(parts.getByLabelText("Host")).toHaveValue("sso.example.com");
    expect(parts.getByLabelText("Path")).toHaveValue("/auth");
    expect(screen.getByLabelText("Query value 2")).toHaveValue("https://app.example.com/cb?x=1");
    const fragment = within(screen.getByRole("region", { name: "Fragment parameters" }));
    expect(fragment.getByLabelText("Fragment value 1")).toHaveValue("abc");
    expect(screen.getByRole("status")).toHaveTextContent("2 query parameters · 2 in the fragment");
    // Unedited, the result would only repeat the input.
    expect(screen.queryByRole("region", { name: "Result URL" })).not.toBeInTheDocument();
  });

  it("copies a path segment from its chip", async () => {
    const user = userEvent.setup();
    render(<UrlView />);
    paste("https://api.example.com/v1/users/019834a0-0030-7000-8000-000000000002");
    await user.click(screen.getByRole("button", { name: "Copy segment 3: 019834a0-0030-7000-8000-000000000002" }));
    expect(await navigator.clipboard.readText()).toBe("019834a0-0030-7000-8000-000000000002");
    expect(within(screen.getByRole("region", { name: "Query parameters" })).getByText("None")).toBeInTheDocument();
  });

  it("rebuilds the URL as parameters are edited, and resets", async () => {
    render(<UrlView />);
    paste("https://a.com/p?x=1");
    const query = within(screen.getByRole("region", { name: "Query parameters" }));
    await userEvent.click(query.getByRole("button", { name: "Add query parameter" }));
    // An empty row changes nothing yet.
    expect(screen.queryByRole("region", { name: "Result URL" })).not.toBeInTheDocument();
    fireEvent.change(query.getByLabelText("Query value 1"), { target: { value: "a b" } });
    fireEvent.change(query.getByLabelText("Query name 2"), { target: { value: "y" } });
    fireEvent.change(query.getByLabelText("Query value 2"), { target: { value: "2" } });
    expect(screen.getByText("Rebuilt URL")).toBeInTheDocument();
    expect(resultUrl()).toBe("https://a.com/p?x=a+b&y=2");

    // Value fields grow for long tokens but never take a line break.
    await userEvent.type(query.getByLabelText("Query value 2"), "{Enter}3");
    expect(query.getByLabelText("Query value 2")).toHaveValue("23");
    fireEvent.change(query.getByLabelText("Query value 2"), { target: { value: "2" } });

    await userEvent.click(query.getByRole("button", { name: "Remove x" }));
    expect(resultUrl()).toBe("https://a.com/p?y=2");

    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.queryByRole("region", { name: "Result URL" })).not.toBeInTheDocument();
  });

  it("opens a nested redirect URL in the parser", async () => {
    render(<UrlView />);
    paste(URL_IN);
    await userEvent.click(screen.getByRole("button", { name: "Parse redirect_uri as a URL" }));
    expect(screen.getByLabelText("URL to parse")).toHaveValue("https://app.example.com/cb?x=1");
    expect(within(screen.getByRole("region", { name: "Parts" })).getByLabelText("Host")).toHaveValue("app.example.com");
  });

  it("assumes https without a scheme and reports invalid URLs", () => {
    render(<UrlView />);
    paste("example.com/a?b=1");
    expect(screen.getByText(/https:\/\/ was assumed/)).toBeInTheDocument();
    paste("http://exa mple.com");
    expect(screen.getByRole("alert")).toHaveTextContent("Not a URL");
  });

  it("goes back from a nested URL to the one it came from", async () => {
    render(<UrlView />);
    paste(URL_IN);
    await userEvent.click(screen.getByRole("button", { name: "Parse redirect_uri as a URL" }));
    await userEvent.click(screen.getByRole("button", { name: "Back to sso.example.com" }));
    expect(screen.getByLabelText("URL to parse")).toHaveValue(URL_IN);
    expect(screen.queryByRole("button", { name: /^Back to/ })).not.toBeInTheDocument();
  });

  it("reads a URL pasted in quotes", () => {
    render(<UrlView />);
    paste(`"https://a.com/x?y=1"`);
    expect(within(screen.getByRole("region", { name: "Parts" })).getByLabelText("Host")).toHaveValue("a.com");
    expect(screen.getByLabelText("Query value 1")).toHaveValue("1");
  });

  it("decodes what values hold: a JWT on request, times and durations at once", async () => {
    render(<UrlView />);
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0IiwiZXhwIjoxNzk2Mjk5MjAwfQ.c2ln";
    paste(`https://app.example.com/cb#id_token=${jwt}&expires_in=300&iat=1796299200`);
    const fragment = within(screen.getByRole("region", { name: "Fragment parameters" }));
    expect(fragment.getByText("5 minutes")).toBeInTheDocument();
    expect(fragment.getByText(/^2026-12-03T12:00:00Z · /)).toBeInTheDocument();
    expect(fragment.getByText("expires 2026-12-03T12:00:00Z")).toBeInTheDocument();
    await userEvent.click(fragment.getByRole("button", { name: "Show decoded id_token" }));
    expect(fragment.getByLabelText("id_token payload")).toHaveTextContent('"sub": "1234"');
    await userEvent.click(fragment.getByRole("button", { name: "Hide decoded id_token" }));
    expect(fragment.queryByLabelText("id_token payload")).not.toBeInTheDocument();
    // In full, with its signature checked, in the JWT tool.
    const sent = vi.fn();
    const stop = onSendToTool(sent);
    await userEvent.click(fragment.getByRole("button", { name: "Open in JWT" }));
    expect(sent).toHaveBeenCalledWith("jwt", true);
    stop();
  });

  it("says a non-URL isn't one, rather than putting https:// in front of it", () => {
    render(<UrlView />);
    paste("ht!tp://bad url");
    expect(screen.getByRole("alert")).toHaveTextContent("Not a URL");
    expect(screen.queryByRole("region", { name: "Parts" })).not.toBeInTheDocument();
  });

  it("warns about a broken % escape until the value is edited", () => {
    render(<UrlView />);
    paste("https://a.com/?q=%E0%A4%A");
    expect(screen.getByText(/broken % escape/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Query value 1"), { target: { value: "ok" } });
    expect(screen.queryByText(/broken % escape/)).not.toBeInTheDocument();
    expect(resultUrl()).toBe("https://a.com/?q=ok");
  });

  it("filters a long list by name or value, keeping each row's own labels", () => {
    render(<UrlView />);
    const params = Array.from({ length: 10 }, (_, i) => `p${i}=v${i}`).join("&");
    paste(`https://a.com/?${params}&utm_source=mail&token=abc`);
    const query = within(screen.getByRole("region", { name: "Query parameters" }));
    fireEvent.change(query.getByLabelText("Filter query parameters"), { target: { value: "UTM" } });
    expect(query.getByText("1 of 12")).toBeInTheDocument();
    expect(query.getByLabelText("Query value 11")).toHaveValue("mail");
    expect(query.queryByLabelText("Query value 1")).not.toBeInTheDocument();
    fireEvent.change(query.getByLabelText("Query value 11"), { target: { value: "web" } });
    expect(resultUrl()).toContain("utm_source=web&token=abc");
    fireEvent.change(query.getByLabelText("Filter query parameters"), { target: { value: "nothing" } });
    expect(query.getByText("No parameter matches “nothing”.")).toBeInTheDocument();
    // Short lists need no filter.
    paste("https://a.com/?a=1");
    expect(screen.queryByLabelText("Filter query parameters")).not.toBeInTheDocument();
  });

  it("bulk-edits parameters as text", async () => {
    render(<UrlView />);
    paste("https://a.com/p?q=a%20b&page=1");
    await userEvent.click(screen.getByRole("button", { name: "Bulk edit query parameters" }));
    const text = screen.getByLabelText("Query parameters as text");
    expect(text).toHaveValue("q: a b\npage: 1");
    fireEvent.change(text, { target: { value: "q: a b\npage: 2\nsort: name asc" } });
    expect(resultUrl()).toBe("https://a.com/p?q=a%20b&page=2&sort=name+asc");
    await userEvent.click(screen.getByRole("button", { name: /Edit as list/ }));
    expect(screen.getByLabelText("Query value 3")).toHaveValue("name asc");
  });

  it("edits the parts with the parameters into one URL, saying what it can't take", async () => {
    render(<UrlView />);
    paste("https://api.example.com:8443/v1/items?x=1#top");
    const parts = within(screen.getByRole("region", { name: "Parts" }));
    fireEvent.change(parts.getByLabelText("Host"), { target: { value: "staging.example.com" } });
    fireEvent.change(parts.getByLabelText("Port"), { target: { value: "" } });
    fireEvent.change(parts.getByLabelText("Path"), { target: { value: "/v2/items" } });
    fireEvent.change(screen.getByLabelText("Query value 1"), { target: { value: "2" } });
    expect(resultUrl()).toBe("https://staging.example.com/v2/items?x=2#top");
    // The origin follows.
    expect(parts.getByText("https://staging.example.com")).toBeInTheDocument();

    fireEvent.change(parts.getByLabelText("Port"), { target: { value: "web" } });
    expect(parts.getByText(/A port is a number/)).toBeInTheDocument();
    expect(parts.getByLabelText("Port")).toHaveAttribute("aria-invalid", "true");
    expect(resultUrl()).toBe("https://staging.example.com:8443/v2/items?x=2#top");

    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(parts.getByLabelText("Host")).toHaveValue("api.example.com");
    expect(screen.queryByRole("region", { name: "Result URL" })).not.toBeInTheDocument();
  });

  it("shows credentials only when the URL has them, and no fragment field when it holds parameters", () => {
    render(<UrlView />);
    paste("https://a.com/cb#k=v");
    const parts = () => within(screen.getByRole("region", { name: "Parts" }));
    expect(parts().queryByLabelText("Username")).not.toBeInTheDocument();
    expect(parts().queryByLabelText("Fragment")).not.toBeInTheDocument();
    paste("https://ann:pw@a.com/");
    expect(parts().getByLabelText("Username")).toHaveValue("ann");
    expect(parts().getByLabelText("Fragment")).toHaveValue("");
  });

  it("saves the URL to Notes, and the rebuilt one from its card", async () => {
    const sent: string[] = [];
    function Notes() {
      useReceive("notes", (text) => sent.push(text));
      return null;
    }
    render(
      <>
        <UrlView />
        <Notes />
      </>,
    );
    const save = () => screen.getAllByRole("button", { name: "Save to Notes" });
    expect(save()[0]).toBeDisabled();
    paste("https://a.com/p?x=1");
    await userEvent.click(save()[0]);
    const x = screen.getByLabelText("Query value 1");
    await userEvent.clear(x);
    await userEvent.type(x, "2");
    await userEvent.click(within(screen.getByRole("region", { name: "Result URL" })).getByRole("button", { name: "Save to Notes" }));
    expect(sent).toEqual(["https://a.com/p?x=1", "https://a.com/p?x=2"]);
  });

  it("takes a URL opened from Notes; Back returns to the one that was here", async () => {
    render(<UrlView />);
    paste("https://mine.example.com/a");
    act(() => sendToTool("url", "https://scratch.example.com/b"));
    expect(screen.getByLabelText("URL to parse")).toHaveValue("https://scratch.example.com/b");
    await userEvent.click(screen.getByRole("button", { name: "Back to mine.example.com" }));
    expect(screen.getByLabelText("URL to parse")).toHaveValue("https://mine.example.com/a");
  });
});
