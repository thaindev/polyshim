import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { JsonTree } from "./JsonTree";

// The tree is built by the Rust `json_tree` command; use a JS encoder of the same binary.
vi.mock("../../lib/json", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/json")>()),
  buildJsonTree: (await import("../../../test/fakeJsonTree")).fakeBuildJsonTree,
}));

/** Renders and waits for the asynchronously built tree. */
const renderTree = async (text: string) => {
  render(<JsonTree text={text} />);
  await screen.findAllByRole("treeitem");
};

const SAMPLE = '{"data":{"total":16,"items":[{"id":"RLFC3870","city":{"en":"RIYADH"}}]},"ok":true}';
const items = () => screen.getAllByRole("treeitem").map((el) => el.textContent);
const row = (text: string) => screen.getAllByRole("treeitem").find((el) => el.textContent === text)!;

describe("JsonTree", () => {
  it("shows two levels by default with colored kinds and sizes", async () => {
    await renderTree(SAMPLE);
    expect(items()).toEqual(["{2}", '"data":{2}', '"total":16', '"items":[1]', '"ok":true']);
  });

  it("expands and collapses a node", async () => {
    await renderTree(SAMPLE);
    const itemsRow = screen.getAllByRole("treeitem")[3];
    expect(itemsRow).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(within(itemsRow).getByRole("button", { name: "Expand" }));
    expect(items()).toContain("0:{2}");

    await userEvent.click(within(screen.getAllByRole("treeitem")[3]).getByRole("button", { name: "Collapse" }));
    expect(items()).not.toContain("0:{2}");
  });

  it("expands all and collapses all", async () => {
    await renderTree(SAMPLE);
    await userEvent.click(screen.getByRole("button", { name: "Expand all" }));
    expect(items()).toContain('"en":"RIYADH"');
    await userEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(items()).toEqual(["{2}"]);
  });

  it("search reveals matches and their path", async () => {
    await renderTree(SAMPLE);
    await userEvent.type(screen.getByLabelText("Search tree"), "riyadh");
    // Search is debounced.
    await waitFor(() => expect(items()).toEqual(["{2}", '"data":{2}', '"items":[1]', "0:{2}", '"city":{1}', '"en":"RIYADH"']));
  });


  it("only renders rows near the viewport", async () => {
    const big = JSON.stringify(Array.from({ length: 5000 }, (_, i) => i));
    await renderTree(big);
    expect(screen.getByRole("tree").firstElementChild).toHaveStyle({ height: `${5001 * 22}px` });
    expect(screen.getAllByRole("treeitem").length).toBeLessThan(100);
  });

  it("copies a node's path", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await renderTree(SAMPLE);
    await userEvent.click(screen.getByRole("button", { name: "Expand all" }));

    const city = row('"en":"RIYADH"');
    expect(city).toHaveAttribute("title", "data.items[0].city.en");
    await userEvent.click(within(city).getByRole("button", { name: "Copy path data.items[0].city.en" }));
    expect(writeText).toHaveBeenCalledWith("data.items[0].city.en");
    expect(within(city).getByRole("button", { name: /Copy path/ })).toHaveAttribute("title", "Copied");
  });

  it("has no copy button on the root", async () => {
    await renderTree(SAMPLE);
    expect(within(screen.getAllByRole("treeitem")[0]).queryByRole("button", { name: /Copy path/ })).toBeNull();
  });

  describe("keyboard", () => {
    const active = () => screen.getAllByRole("treeitem").find((el) => el.getAttribute("aria-selected") === "true")?.textContent;
    const focusTree = async () => {
      await userEvent.click(screen.getByLabelText("Search tree"));
      await userEvent.tab(); // Expand all
      await userEvent.tab(); // Collapse all
      await userEvent.tab(); // tree (row buttons are not tab stops)
      expect(screen.getByRole("tree")).toHaveFocus();
    };

    it("moves with arrows, Home and End", async () => {
      await renderTree(SAMPLE);
      await focusTree();
      expect(active()).toBe("{2}");
      await userEvent.keyboard("{ArrowDown}{ArrowDown}");
      expect(active()).toBe('"total":16');
      await userEvent.keyboard("{End}");
      expect(active()).toBe('"ok":true');
      await userEvent.keyboard("{Home}");
      expect(active()).toBe("{2}");
      expect(screen.getByRole("tree")).toHaveAttribute("aria-activedescendant", screen.getAllByRole("treeitem")[0].id);
    });

    it("expands, enters and leaves with left/right", async () => {
      await renderTree(SAMPLE);
      await focusTree();
      await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}"); // items (collapsed)
      expect(active()).toBe('"items":[1]');

      await userEvent.keyboard("{ArrowRight}");
      expect(items()).toContain("0:{2}");
      await userEvent.keyboard("{ArrowRight}");
      expect(active()).toBe("0:{2}");

      await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
      expect(active()).toBe('"items":[1]');
      await userEvent.keyboard("{ArrowLeft}");
      expect(items()).not.toContain("0:{2}");
    });

    it("toggles with Enter and Space", async () => {
      await renderTree(SAMPLE);
      await focusTree();
      await userEvent.keyboard("{ArrowDown}{Enter}");
      expect(items()).toEqual(["{2}", '"data":{2}', '"ok":true']);
      await userEvent.keyboard(" ");
      expect(items()).toContain('"total":16');
    });

    it("copies the active row's path with ⌘C", async () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      await renderTree(SAMPLE);
      await focusTree();
      await userEvent.keyboard("{ArrowDown}{ArrowDown}{Meta>}c{/Meta}");
      expect(writeText).toHaveBeenCalledWith("data.total");
    });

    it("clicking a row makes it active and focuses the tree", async () => {
      await renderTree(SAMPLE);
      await userEvent.click(row('"ok":true'));
      expect(active()).toBe('"ok":true');
      expect(screen.getByRole("tree")).toHaveFocus();
    });
  });

  it("reports invalid JSON", async () => {
    render(<JsonTree text="{oops" />);
    expect(await screen.findByText("Not valid JSON")).toBeInTheDocument();
  });
});
