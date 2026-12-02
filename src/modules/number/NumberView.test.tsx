import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import NumberView from "./NumberView";

const type = (value: string) => fireEvent.change(screen.getByLabelText("Number"), { target: { value } });
const group = (name: string) => within(screen.getByRole("region", { name }));

describe("NumberView", () => {
  it("writes a number in every base, and as the smallest integer it fits", () => {
    render(<NumberView />);
    type("0xff");
    expect(group("Bases").getByText("255")).toBeInTheDocument();
    expect(group("Bases").getByText("0b1111_1111")).toBeInTheDocument();
    expect(group("Bases").getByText("0o377")).toBeInTheDocument();
    expect(group("As an 8-bit integer").getByText("-1")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Read as hex");
  });

  it("reads in the chosen base and size", async () => {
    render(<NumberView />);
    type("1010");
    expect(group("Bases").getByText("0x3F2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Bin" }));
    expect(group("Bases").getByText("10")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "32" }));
    expect(group("As a 32-bit integer").getByText("0x0000000A")).toBeInTheDocument();
  });

  it("shows negatives in two's complement, and says when a number doesn't fit", async () => {
    render(<NumberView />);
    type("-1");
    await userEvent.click(screen.getByRole("radio", { name: "16" }));
    expect(group("As a 16-bit integer").getByText("65,535")).toBeInTheDocument();
    type("70000");
    expect(group("As a 16-bit integer").getByText(/Doesn't fit in 16 bits/)).toBeInTheDocument();
  });

  it("reads sizes, and shows a number as a size", async () => {
    const user = userEvent.setup();
    render(<NumberView />);
    type("1.5 GiB");
    expect(group("Bases").getByText("1,610,612,736")).toBeInTheDocument();
    // Copied without the commas, to paste into code.
    await user.click(group("Bases").getByRole("button", { name: "Copy Decimal" }));
    expect(await navigator.clipboard.readText()).toBe("1610612736");
    expect(group("As a size in bytes").getByText("1.61 GB")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Read 1.5 GiB as bytes");
  });

  it("reads 512 B as bytes, but 512b as hex", () => {
    render(<NumberView />);
    type("512 B");
    expect(group("Bases").getByText("512")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Read 512 B as bytes");
    type("512b");
    expect(screen.getByRole("status")).toHaveTextContent("Read as hex");
  });

  it("shows the character for a code point", () => {
    render(<NumberView />);
    type("65");
    expect(group("Bases").getByText("A · U+0041")).toBeInTheDocument();
  });

  it("explains what it can't read", () => {
    render(<NumberView />);
    type("1.5");
    expect(screen.getByRole("alert")).toHaveTextContent("Whole numbers only");
  });
});
