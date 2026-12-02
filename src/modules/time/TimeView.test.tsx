import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TimeView from "./TimeView";

const result = () => within(screen.getByRole("region", { name: "Result" }));
/** The value shown under a format label, e.g. "ISO 8601 (UTC)". */
const valueOf = (label: string) => result().getByText(label).nextElementSibling?.querySelector("code")?.textContent;
const clock = (name: string) => within(result().getByRole("group", { name }));
const type = (text: string) => fireEvent.change(screen.getByLabelText("Timestamp or date"), { target: { value: text } });

describe("TimeView", () => {
  beforeEach(() => localStorage.clear());

  it("shows the live current time when empty", () => {
    render(<TimeView />);
    expect(result().getByText("Current time (live)")).toBeInTheDocument();
    const seconds = Number(valueOf("Seconds"));
    expect(Math.abs(seconds - Date.now() / 1000)).toBeLessThan(5);
    expect(screen.getByRole("status")).toHaveTextContent(/Now \d{10}/);
  });

  it("converts a pasted timestamp", () => {
    render(<TimeView />);
    type("1796096180");
    expect(result().getByText("Unix seconds (detected from length)")).toBeInTheDocument();
    expect(valueOf("ISO 8601 (UTC)")).toBe("2026-12-01T03:36:20Z");
    expect(valueOf("Milliseconds")).toBe("1796096180000");
    expect(clock("Local time").getByText(/^\d{2}:\d{2}:20$/)).toBeInTheDocument();
    // Local date depends on the machine's zone (Nov 30 in the Americas).
    expect(clock("Local time").getByText(/^\w+day, (November 30|December 1), 2026$/)).toBeInTheDocument();
  });

  it("fills in now and lets the unit be forced", async () => {
    render(<TimeView />);
    await userEvent.click(screen.getByRole("button", { name: "Now" }));
    expect((screen.getByLabelText("Timestamp or date") as HTMLInputElement).value).toMatch(/^\d{10}$/);

    type("1796096180");
    await userEvent.selectOptions(screen.getByLabelText("Unit"), "ms");
    expect(valueOf("ISO 8601 (UTC)")).toBe("1970-01-21T18:54:56.180Z");
  });

  it("shows an extra time zone and remembers it", async () => {
    const { unmount } = render(<TimeView />);
    type("2026-12-01T03:36:20Z");
    await userEvent.type(screen.getByLabelText("Extra time zone"), "asia/riyadh");
    expect(clock("Asia/Riyadh").getByText("06:36:20")).toBeInTheDocument();
    expect(clock("Asia/Riyadh").getByText("GMT+3")).toBeInTheDocument();
    unmount();

    render(<TimeView />);
    expect(screen.getByLabelText("Extra time zone")).toHaveValue("Asia/Riyadh");
  });

  it("finds zones by name with spaces, and clears the zone when emptied", async () => {
    render(<TimeView />);
    type("2026-12-01T03:36:20Z");
    const field = screen.getByLabelText("Extra time zone");
    await userEvent.clear(field); // the previous test saved a zone
    await userEvent.type(field, "america/new york");
    expect(clock("America/New_York").getByText("22:36:20")).toBeInTheDocument();
    await userEvent.clear(field);
    expect(screen.queryByRole("group", { name: "America/New_York" })).not.toBeInTheDocument();
  });

  it("copies a value", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<TimeView />);
    type("1796096180");
    await userEvent.click(screen.getByRole("button", { name: "Copy ISO 8601 (UTC)" }));
    expect(writeText).toHaveBeenCalledWith("2026-12-01T03:36:20Z");
  });

  it("explains input it cannot read", () => {
    render(<TimeView />);
    type("next tuesday-ish");
    expect(screen.getByRole("alert")).toHaveTextContent("Not a timestamp or date I can read");
  });
});
