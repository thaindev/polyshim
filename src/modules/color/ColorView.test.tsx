import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import ColorView from "./ColorView";

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { selector: "input[type=text]" }), { target: { value } });
const formats = () => within(screen.getByRole("region", { name: "Formats" }));

describe("ColorView", () => {
  it("writes a color every way and says what it read", () => {
    render(<ColorView />);
    expect(screen.getByText(/Type a color/)).toBeInTheDocument();
    type("Color", "hsl(9 100% 64%)");
    expect(formats().getByText("#ff6347")).toBeInTheDocument();
    expect(formats().getByText("rgb(255, 99, 71)")).toBeInTheDocument();
    expect(formats().getByText("0xFFFF6347")).toBeInTheDocument();
    expect(formats().getByText("tomato")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Read as HSL");
  });

  it("grades contrast against the background, and swaps them", async () => {
    render(<ColorView />);
    type("Color", "#767676");
    const card = within(screen.getByRole("region", { name: "Contrast" }));
    expect(card.getByText("4.54 : 1")).toBeInTheDocument();
    expect(card.getByText("AA").querySelector("[aria-label]")).toHaveAttribute("aria-label", "Pass");
    expect(card.getByText("AAA").querySelector("[aria-label]")).toHaveAttribute("aria-label", "Fail");
    await userEvent.click(screen.getByRole("button", { name: "Swap color and background" }));
    expect(screen.getByLabelText("Color", { selector: "input[type=text]" })).toHaveValue("#ffffff");
    expect(screen.getByLabelText("Background", { selector: "input[type=text]" })).toHaveValue("#767676");
  });

  it("takes a picked color", () => {
    render(<ColorView />);
    fireEvent.change(screen.getByLabelText("Pick a color"), { target: { value: "#336699" } });
    expect(screen.getByLabelText("Color", { selector: "input[type=text]" })).toHaveValue("#336699");
  });

  it("explains what it can't read, and warns about colors screens can't show", () => {
    render(<ColorView />);
    type("Color", "blurple");
    expect(screen.getByRole("alert")).toHaveTextContent("Not a color");
    type("Color", "oklch(70% 0.4 150)");
    expect(screen.getByText(/Outside what screens show/)).toBeInTheDocument();
  });

  it("offers the nearest color that passes AA, and uses it", async () => {
    render(<ColorView />);
    fireEvent.change(screen.getByRole("textbox", { name: "Color" }), { target: { value: "tomato" } });
    const contrastCard = within(screen.getByRole("region", { name: "Contrast" }));
    expect(contrastCard.getByText(/Darker for AA:/)).toBeInTheDocument();
    await userEvent.click(contrastCard.getByRole("button", { name: "Use" }));
    expect((screen.getByRole("textbox", { name: "Color" }) as HTMLInputElement).value).toMatch(/^#[0-9a-f]{6}$/);
    // It passes now: no more offer for AA.
    expect(screen.queryByText(/for AA:/)).not.toBeInTheDocument();
  });
});
