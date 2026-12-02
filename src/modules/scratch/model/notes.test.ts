import { describe, expect, it } from "vitest";
import { type Note, daysLeft, keep, deserialize, dropExpired, languageOf, lineCount, matchLine, newNote, previewOf, search, serialize, sorted, targetOf, titleOf } from "./notes";

const DAY = 24 * 60 * 60 * 1000;
const note = (patch: Partial<Note>): Note => ({ ...newNote("x", 0), ...patch });

describe("titleOf", () => {
  it("is the first line, empty when that line is, or the name given", () => {
    expect(titleOf({ text: "  token abc \nmore" })).toBe("token abc");
    expect(titleOf({ text: '{\n  "a": 1\n}' })).toBe("{");
    expect(titleOf({ text: "\nsecond line" })).toBe("");
    expect(titleOf({ text: "first\nsecond", title: "Gateway config" })).toBe("Gateway config");
    expect(titleOf({ text: "first", title: "" })).toBe("");
  });
});

describe("previewOf", () => {
  it("is the first non-blank line the title doesn't show", () => {
    expect(previewOf({ text: "title\n\n   \n  body \nmore" })).toBe("body");
    expect(previewOf({ text: "only line" })).toBe("");
    expect(previewOf({ text: "first\nsecond", title: "Named" })).toBe("first");
    expect(previewOf({ text: "a\n" + "x".repeat(10_000) })).toHaveLength(120);
  });
});

describe("matchLine", () => {
  it("is the line where the text is found, cut around it", () => {
    expect(matchLine({ text: "title\n  key: SECRET value" }, "secret")).toBe("key: SECRET value");
    expect(matchLine({ text: "title\n" + "a".repeat(50) + "secret" + "b".repeat(200) }, "secret")).toMatch(/^…a{30}secretb+…$/);
    expect(matchLine({ text: "secret in the title" }, "secret")).toBe("");
    expect(matchLine({ text: "nothing" }, "secret")).toBe("");
    expect(matchLine({ text: "x" }, " ")).toBe("");
  });
});

describe("languageOf", () => {
  it.each([
    ['{"a": 1}', "json"],
    ["curl https://a.com", "shell"],
    ['fetch("https://a.com", {})', "javascript"],
    ['Invoke-WebRequest -Uri "https://a.com"', "powershell"],
    ["hello", "text"],
  ])("%s", (text, expected) => {
    expect(languageOf(text)).toBe(expected);
  });
});

describe("lineCount", () => {
  it("counts lines", () => {
    expect(lineCount("")).toBe(1);
    expect(lineCount("a\nb\n")).toBe(3);
  });
});

describe("expiry", () => {
  it("drops unpinned notes not edited for 7 days, keeps pinned ones", () => {
    const now = 30 * DAY;
    const notes = [note({ id: "old", updated: now - 7 * DAY }), note({ id: "recent", updated: now - 6 * DAY }), note({ id: "pinned", updated: 0, pinned: true })];
    const kept = dropExpired(notes, now);
    expect(kept.notes.map((n) => n.id)).toEqual(["recent", "pinned"]);
    expect(kept.dropped).toBe(1);
  });

  it("counts the days left", () => {
    expect(daysLeft(note({ updated: 0 }), 0)).toBe(7);
    expect(daysLeft(note({ updated: 0 }), 6.5 * DAY)).toBe(1);
    // Edited after the clock on screen last ticked.
    expect(daysLeft(note({ updated: DAY }), 0)).toBe(7);
  });
});

describe("list", () => {
  it("puts pinned notes first, then the latest edit", () => {
    const notes = [note({ id: "a", updated: 1 }), note({ id: "b", updated: 3 }), note({ id: "c", updated: 2, pinned: true })];
    expect(sorted(notes).map((n) => n.id)).toEqual(["c", "b", "a"]);
    // "b" held where it was before its last edit.
    expect(sorted(notes, (n) => (n.id === "b" ? 0 : n.updated)).map((n) => n.id)).toEqual(["c", "a", "b"]);
  });

  it("searches the text, ignoring case", () => {
    const notes = [note({ id: "a", text: "Bearer XYZ" }), note({ id: "b", text: "hello" })];
    expect(search(notes, " xyz ").map((n) => n.id)).toEqual(["a"]);
    expect(search([note({ id: "t", text: "{}", title: "Gateway" })], "gate").map((n) => n.id)).toEqual(["t"]);
    expect(search(notes, "")).toHaveLength(2);
  });
});

describe("file", () => {
  it("reads back what it saves; nothing before the first save", () => {
    const notes = [note({ id: "a", text: "x\ny", pinned: true }), note({ id: "b", title: "Named" })];
    expect(deserialize(serialize(notes))).toEqual(notes);
    expect(deserialize("")).toEqual([]);
  });

  it("is null for a file it can't read, so that file isn't saved over", () => {
    expect(deserialize("{broken")).toBeNull();
    expect(deserialize('{"other":1}')).toBeNull();
  });

  it("skips entries that aren't notes", () => {
    expect(deserialize(JSON.stringify({ notes: [{ id: "a", text: "t", updated: 5 }, { id: 1 }, null] }))).toEqual([{ id: "a", text: "t", updated: 5, created: 5, pinned: false }]);
  });
});

describe("targetOf", () => {
  it.each([
    ['{"a": 1}', "json"],
    ["[1, 2]\n", "json"],
    ["https://example.com/a?b=1", "url"],
    ["curl 'https://example.com' -H 'x: 1'", "curl"],
    ['fetch("https://example.com", { "method": "GET" });', "curl"],
    ['Invoke-WebRequest -Uri "https://example.com"', "curl"],
    ["just text", null],
    ["https://a.com and more words", null],
    ["", null],
  ])("%s", (text, expected) => {
    expect(targetOf(text)).toBe(expected);
  });
});

describe("keep", () => {
  it("adds new text, and moves text already kept to the top instead of keeping it twice", () => {
    const first = keep([], "a", 1);
    expect(first.notes).toMatchObject([{ text: "a", updated: 1 }]);
    const second = keep(first.notes, "b", 2);
    expect(second.notes).toHaveLength(2);
    const again = keep(second.notes, "a", 3);
    expect(again.notes).toHaveLength(2);
    expect(again.id).toBe(first.id);
    expect(again.notes.find((n) => n.id === first.id)!.updated).toBe(3);
  });
});
