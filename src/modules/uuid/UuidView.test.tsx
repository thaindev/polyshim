import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import UuidView from "./UuidView";

const generated = () => (screen.getByLabelText("Generated ids") as HTMLTextAreaElement).value.split("\n");

describe("UuidView", () => {
  it("generates five v4 UUIDs by default and regenerates on demand", async () => {
    render(<UuidView />);
    const first = generated();
    expect(first).toHaveLength(5);
    first.forEach((id) => expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/));
    await userEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(generated()).not.toEqual(first);
  });

  it("switches kind, count and format", async () => {
    render(<UuidView />);
    await userEvent.click(screen.getByRole("radio", { name: "UUID v7" }));
    fireEvent.change(screen.getByLabelText("How many"), { target: { value: "3" } });
    await userEvent.click(screen.getByRole("checkbox", { name: "Uppercase" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Hyphens" }));
    expect(generated()).toHaveLength(3);
    generated().forEach((id) => expect(id).toMatch(/^[0-9A-F]{12}7[0-9A-F]{19}$/));
    expect(screen.getByText("3 UUID v7s")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "ULID" }));
    expect(screen.queryByRole("checkbox", { name: "Uppercase" })).not.toBeInTheDocument();
    generated().forEach((id) => expect(id).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/));
  });

  it("re-formats the same ids instead of generating new ones", async () => {
    render(<UuidView />);
    const first = generated();
    await userEvent.click(screen.getByRole("checkbox", { name: "Uppercase" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Hyphens" }));
    expect(generated()).toEqual(first.map((id) => id.toUpperCase().replaceAll("-", "")));
  });

  it("lets the count be retyped freely", async () => {
    render(<UuidView />);
    const field = screen.getByLabelText("How many");
    await userEvent.clear(field);
    expect(field).toHaveValue(null); // empty while editing, the last batch stays
    expect(generated()).toHaveLength(5);
    await userEvent.type(field, "20");
    expect(generated()).toHaveLength(20);
    await userEvent.clear(field);
    await userEvent.tab();
    expect(field).toHaveValue(20);
  });

  it("inspects a pasted id and shows when it was made", () => {
    render(<UuidView />);
    fireEvent.change(screen.getByLabelText("UUID or ULID to inspect"), { target: { value: "01a22fac-bf9b-7000-8000-000000000000" } });
    const details = within(screen.getByLabelText("Details"));
    expect(details.getByText("7 (Unix time, random)")).toBeInTheDocument();
    expect(details.getByText(/^2026-12-01T03:36:20\.123Z · /)).toBeInTheDocument();
    expect(details.getByText("01M8QTSFWVE008000000000000")).toBeInTheDocument();
  });

  it("explains input that is not an id", () => {
    render(<UuidView />);
    fireEvent.change(screen.getByLabelText("UUID or ULID to inspect"), { target: { value: "hello" } });
    expect(screen.getByText(/^Not a UUID/)).toBeInTheDocument();
  });
});
