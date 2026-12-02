import { describe, expect, it } from "vitest";
import { treeOf } from "../../test/fakeJsonTree";
import {
  allContainerIds,
  expandedToDepth,
  flattenTree,
  isContainer,
  kindOf,
  rowPath,
  treeKeyAction,
  valueText,
} from "./jsonTree";

// Trees come from the Rust `json_tree` command; tests use a JS encoder of the same
// binary layout. Lossless parsing (big numbers, duplicate keys) is tested in Rust.

const SAMPLE = '{"data":{"total":16,"items":[{"id":"RLFC3870","city":{"en":"RIYADH"}},{"id":"RLFC3870-G-001"}]},"ok":true}';

/** Row labels like "data", "items", "0", "id" for readable assertions. */
const keys = (rows: ReturnType<typeof flattenTree>) => rows.map((r) => (r.key === null ? "$" : String(r.key)));

describe("decoded tree", () => {
  it("exposes every kind of value", () => {
    const tree = treeOf(' {"s":"x\\"y","n":-1500,"t":true,"f":false,"z":null,"a":[],"o":{}} ');
    expect(kindOf(tree, 0)).toBe("object");
    const children = Array.from({ length: tree.size - 1 }, (_, i) => i + 1);
    expect(children.map((id) => [kindOf(tree, id), valueText(tree, id)])).toEqual([
      ["string", '"x\\"y"'],
      ["number", "-1500"],
      ["boolean", "true"],
      ["boolean", "false"],
      ["null", "null"],
      ["array", "[0]"],
      ["object", "{0}"],
    ]);
    expect(children.filter((id) => isContainer(tree, id))).toEqual([6, 7]);
  });

  it("slices non-ASCII keys and values by UTF-16 offsets", () => {
    const tree = treeOf('{"é":"😀x","k":"v"}');
    const rows = flattenTree(tree, new Set([0]));
    expect(rows.map((r) => [r.key, valueText(tree, r.id)])).toEqual([
      [null, "{2}"],
      ["é", '"😀x"'],
      ["k", '"v"'],
    ]);
  });
});

describe("flattenTree", () => {
  const root = treeOf(SAMPLE);

  it("shows the default two levels", () => {
    const rows = flattenTree(root, expandedToDepth(root, 2));
    expect(keys(rows)).toEqual(["$", "data", "total", "items", "ok"]);
    expect(rows.map((r) => r.depth)).toEqual([0, 1, 2, 2, 1]);
    expect(rows.find((r) => r.key === "items")).toMatchObject({ expanded: false });
  });

  it("expands everything", () => {
    expect(keys(flattenTree(root, allContainerIds(root)))).toEqual(
      ["$", "data", "total", "items", "0", "id", "city", "en", "1", "id", "ok"],
    );
  });

  it("collapses to the root", () => {
    expect(keys(flattenTree(root, new Set()))).toEqual(["$"]);
  });

  it("search shows matches with their ancestors, auto-expanded", () => {
    const rows = flattenTree(root, new Set(), "riyadh");
    expect(keys(rows)).toEqual(["$", "data", "items", "0", "city", "en"]);
    expect(rows.filter((r) => r.match).map((r) => r.key)).toEqual(["en"]);
  });

  it("search matches keys and array indexes too, case-insensitively", () => {
    expect(keys(flattenTree(root, new Set(), "TOTAL"))).toEqual(["$", "data", "total"]);
    expect(flattenTree(root, new Set(), "g-001").filter((r) => r.match)).toHaveLength(1);
  });

  it("a matching container's children follow the expanded set", () => {
    const cityId = flattenTree(root, allContainerIds(root)).find((r) => r.key === "city")!.id;

    expect(keys(flattenTree(root, new Set(), "city"))).toEqual(["$", "data", "items", "0", "city"]);
    expect(keys(flattenTree(root, new Set([cityId]), "city"))).toEqual(["$", "data", "items", "0", "city", "en"]);
  });

  it("returns only the root when nothing matches", () => {
    expect(keys(flattenTree(root, new Set(), "nothing-here"))).toEqual(["$"]);
  });
});

describe("rowPath", () => {
  const root = treeOf('{"data":{"items":[{"id":1,"first name":"A","$ref":2,"9x":3}]}}');
  const rows = flattenTree(root, allContainerIds(root));
  const pathOf = (key: string | number) => rowPath(rows, rows.findIndex((r) => r.key === key));

  it("builds JavaScript accessors", () => {
    expect(pathOf("data")).toBe("data");
    expect(pathOf("items")).toBe("data.items");
    expect(pathOf(0)).toBe("data.items[0]");
    expect(pathOf("id")).toBe("data.items[0].id");
    expect(pathOf("$ref")).toBe("data.items[0].$ref");
  });

  it("brackets keys that are not identifiers", () => {
    expect(pathOf("first name")).toBe('data.items[0]["first name"]');
    expect(pathOf("9x")).toBe('data.items[0]["9x"]');
  });

  it("is empty for the root and works for a root array", () => {
    expect(rowPath(rows, 0)).toBe("");
    const arr = flattenTree(treeOf('[{"a":1}]'), new Set([0, 1]));
    expect(rowPath(arr, 2)).toBe("[0].a");
  });

  it("follows parents through search-filtered rows", () => {
    const filtered = flattenTree(root, new Set(), "first");
    expect(rowPath(filtered, filtered.length - 1)).toBe('data.items[0]["first name"]');
  });
});

describe("treeKeyAction", () => {
  // Rows: 0 $ · 1 a{} (expanded) · 2 b · 3 c[] (collapsed) · 4 e{} (expanded, empty) · 5 d
  const root = treeOf('{"a":{"b":1},"c":[1],"e":{},"d":2}');
  const rows = flattenTree(root, new Set([0, 1, 5]));
  const act = (index: number, key: string) => treeKeyAction(rows, index, key);
  const idOf = (key: string) => rows.find((r) => r.key === key)!.id;

  it("lays out the fixture as expected", () => {
    expect(rows.map((r) => r.key)).toEqual([null, "a", "b", "c", "e", "d"]);
  });

  it("moves up/down and clamps at the ends", () => {
    expect(act(1, "ArrowDown")).toEqual({ type: "move", index: 2 });
    expect(act(1, "ArrowUp")).toEqual({ type: "move", index: 0 });
    expect(act(0, "ArrowUp")).toBeNull();
    expect(act(5, "ArrowDown")).toBeNull();
  });

  it("jumps with Home/End", () => {
    expect(act(3, "Home")).toEqual({ type: "move", index: 0 });
    expect(act(3, "End")).toEqual({ type: "move", index: 5 });
  });

  it("ArrowRight expands a collapsed container, then enters it", () => {
    expect(act(3, "ArrowRight")).toEqual({ type: "expand", id: idOf("c") });
    expect(act(1, "ArrowRight")).toEqual({ type: "move", index: 2 });
    expect(act(4, "ArrowRight")).toBeNull(); // expanded but empty
    expect(act(2, "ArrowRight")).toBeNull(); // scalar
  });

  it("ArrowLeft collapses an expanded container, otherwise goes to the parent", () => {
    expect(act(1, "ArrowLeft")).toEqual({ type: "collapse", id: idOf("a") });
    expect(act(2, "ArrowLeft")).toEqual({ type: "move", index: 1 });
    expect(act(3, "ArrowLeft")).toEqual({ type: "move", index: 0 });
    expect(act(0, "ArrowLeft")).toEqual({ type: "collapse", id: 0 });
  });

  it("Enter and Space toggle containers only", () => {
    expect(act(1, "Enter")).toEqual({ type: "collapse", id: idOf("a") });
    expect(act(3, " ")).toEqual({ type: "expand", id: idOf("c") });
    expect(act(2, "Enter")).toBeNull();
  });

  it("ignores other keys and missing rows", () => {
    expect(act(1, "x")).toBeNull();
    expect(treeKeyAction(rows, 99, "ArrowDown")).toBeNull();
  });
});
