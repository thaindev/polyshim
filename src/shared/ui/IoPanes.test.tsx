import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { IoLayout } from "./IoPanes";

const KEY = "polyshim:split:test";

function setup() {
  const { container } = render(
    <IoLayout persistKey="test">
      <div>left</div>
      <div>right</div>
    </IoLayout>,
  );
  const layout = container.firstElementChild as HTMLElement;
  const divider = screen.getByRole("separator", { name: "Resize panes" });
  return { layout, divider };
}

describe("IoLayout", () => {
  beforeEach(() => localStorage.clear());

  it("puts the divider between the two panes, split evenly", () => {
    const { layout, divider } = setup();
    expect([...layout.children].map((c) => c.textContent || c.getAttribute("role"))).toEqual([
      "left",
      "separator",
      "right",
    ]);
    expect(divider).toHaveAttribute("aria-valuenow", "50");
  });

  it("resizes with arrow keys and resets on double-click, saving each change", async () => {
    const { layout, divider } = setup();
    divider.focus();
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(divider).toHaveAttribute("aria-valuenow", "40");
    expect(layout.style.getPropertyValue("--left")).toBe("0.4fr");
    expect(layout.style.getPropertyValue("--right")).toBe("0.6fr");
    expect(localStorage.getItem(KEY)).toBe("0.4");

    fireEvent.doubleClick(divider);
    expect(divider).toHaveAttribute("aria-valuenow", "50");
    expect(layout.style.getPropertyValue("--left")).toBe("0.5fr");
    expect(localStorage.getItem(KEY)).toBe("0.5");
  });

  it("restores the saved split", () => {
    localStorage.setItem(KEY, "0.3");
    const { layout, divider } = setup();
    expect(divider).toHaveAttribute("aria-valuenow", "30");
    expect(layout.style.getPropertyValue("--left")).toBe("0.3fr");
  });

  it("ignores an unreadable saved split", () => {
    localStorage.setItem(KEY, "abc");
    const { layout, divider } = setup();
    expect(divider).toHaveAttribute("aria-valuenow", "50");
    expect(layout.style.getPropertyValue("--left")).toBe("");
  });
});
