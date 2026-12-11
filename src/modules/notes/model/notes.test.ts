import { describe, expect, it } from "vitest";
import { type Note, daysLeft, editedAgo, keep, deserialize, moveToTrash, restoreFromTrash, tidyAtStart, trashDaysLeft, languageOf, languageForMode, lineCount, matchLine, modeOf, newNote, previewOf, readable, search, serialize, shownPreview, shownTitle, sorted, targetOf, titleOf } from "./notes";

const DAY = 24 * 60 * 60 * 1000;
const note = (patch: Partial<Note>): Note => ({ ...newNote("x", 0), ...patch });

describe("titleOf", () => {
  it("is the first line that says something (a letter or a digit), or the name given", () => {
    expect(titleOf({ text: "  token abc \nmore" })).toBe("token abc");
    // Brackets, rules and blank lines say nothing, whatever the note holds.
    expect(titleOf({ text: '{\n  "a": 1\n}' })).toBe('"a": 1');
    expect(titleOf({ text: "\nsecond line" })).toBe("second line");
    expect(titleOf({ text: "---\n|---|---|\n[\n  42" })).toBe("42");
    expect(titleOf({ text: "{\n}" })).toBe("");
    expect(titleOf({ text: "first\nsecond", title: "Gateway config" })).toBe("Gateway config");
    expect(titleOf({ text: "first", title: "" })).toBe("");
  });
});

describe("readable", () => {
  it("takes Markdown's marks away from a Markdown note's line", () => {
    expect(readable("## Decrypt **key** for `staging`", true)).toBe("Decrypt key for staging");
    expect(readable("- [x] rotate ~~it~~", true)).toBe("rotate it");
    expect(readable("> said", true)).toBe("said");
    expect(readable("see [the docs](https://x.dev) and ![logo](https://x.dev/a.png)", true)).toBe("see the docs and logo");
  });

  it("reads &amp;, &lt; and &gt; (in notes saved before) as the characters", () => {
    expect(readable("REQ006 My Subscriptions &amp; Try Service", true)).toBe("REQ006 My Subscriptions & Try Service");
    expect(readable("&lt;b&gt; and &amp;lt;", true)).toBe("<b> and &lt;");
    expect(readable("A &amp; B", false)).toBe("A &amp; B");
  });

  it("reads a table's row as its cells, and its rule line as nothing", () => {
    expect(readable("| # | Màn | **US** |", true)).toBe("# · Màn · US");
    expect(readable("| a \\| b | c |", true)).toBe("a | b · c");
    expect(readable("| --- | :---: |", true)).toBe("");
    expect(readable("| # | Màn |", false)).toBe("| # | Màn |");
  });

  it("leaves other notes' lines, and what only looks like marks, as written", () => {
    expect(readable("# not a heading", false)).toBe("# not a heading");
    expect(readable("def __init__(self): a ** b", true)).toBe("def init(self): a ** b");
    expect(readable("#hashtag 2 * 3 * 4", true)).toBe("#hashtag 2 * 3 * 4");
  });

  it("is what the list shows for a Markdown note", () => {
    const note = { text: "# Deploy\nrun **the** job", language: "markdown" as const };
    expect(shownTitle(note)).toBe("Deploy");
    expect(shownPreview(note)).toBe("run the job");
    expect(shownTitle({ ...note, title: "# Named" })).toBe("# Named");
    expect(shownTitle({ text: "# comment\necho", language: "text" })).toBe("# comment");
  });
});

describe("previewOf", () => {
  it("is the next line that says something, after the one the title shows", () => {
    expect(previewOf({ text: "title\n\n   \n  body \nmore" })).toBe("body");
    expect(previewOf({ text: '{\n  "openapi": "3.0.1",\n  "info": {\n    "title": "Admin"' })).toBe('"info": {');
    expect(previewOf({ text: "{\n  [\n  ]\n}\nend", title: "Named" })).toBe("end");
    expect(previewOf({ text: "# Plan\n\n---\n\n| a | b |\n|---|---|" })).toBe("| a | b |");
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
    ["# Deploy\nrun the job", "markdown"],
    ["todo\n- [ ] check the token", "markdown"],
    ["see **this**", "markdown"],
    ["```sql\nselect 1\n```", "markdown"],
    ["#nospace\n- a list", "text"],
  ])("%s", (text, expected) => {
    expect(languageOf(text)).toBe(expected);
  });
});

describe("modes", () => {
  it("are text, Markdown, or code in a language", () => {
    expect(modeOf("text")).toBe("text");
    expect(modeOf("markdown")).toBe("markdown");
    expect(modeOf("json")).toBe("code");
  });

  it("switching to code keeps the language the text looks like, or JavaScript", () => {
    expect(languageForMode("code", '{"a": 1}')).toBe("json");
    expect(languageForMode("code", "# notes")).toBe("javascript");
    expect(languageForMode("markdown", '{"a": 1}')).toBe("markdown");
  });

  it("pasted text gets its mode guessed; a new note is plain text", () => {
    expect(keep([], '{"a": 1}').notes[0].language).toBe("json");
    expect(newNote("x").language).toBe("text");
  });
});

describe("lineCount", () => {
  it("counts lines", () => {
    expect(lineCount("")).toBe(1);
    expect(lineCount("a\nb\n")).toBe(3);
  });
});

describe("expiry", () => {
  it("moves the notes set to expire and not edited for 7 days to the Trash, keeps the others", () => {
    const now = 30 * DAY;
    const notes = [note({ id: "old", updated: now - 7 * DAY, expires: true }), note({ id: "recent", updated: now - 6 * DAY, expires: true }), note({ id: "kept", updated: 0 })];
    const tidied = tidyAtStart(notes, now);
    expect(tidied.notes.map((n) => [n.id, n.deleted])).toEqual([["old", now], ["recent", undefined], ["kept", undefined]]);
    // Restored, it is an ordinary note: not set to expire again at the next start.
    expect(tidied.notes[0]).not.toHaveProperty("expires");
    expect(tidied).toMatchObject({ expired: 1, purged: 0 });
  });

  it("counts the days left", () => {
    expect(daysLeft(note({ updated: 0 }), 0)).toBe(7);
    expect(daysLeft(note({ updated: 0 }), 6.5 * DAY)).toBe(1);
    // Edited after the clock on screen last ticked.
    expect(daysLeft(note({ updated: DAY }), 0)).toBe(7);
  });
});

describe("trash", () => {
  it("moves a note to the Trash and back, as it was", () => {
    const notes = [note({ id: "a", pinned: true, updated: 3 }), note({ id: "b" })];
    const trashed = moveToTrash(notes, "a", 50);
    expect(trashed.find((n) => n.id === "a")).toMatchObject({ deleted: 50, pinned: true, updated: 3 });
    expect(trashed.find((n) => n.id === "b")).not.toHaveProperty("deleted");
    expect(restoreFromTrash(trashed, "a")).toEqual(notes);
  });

  it("deletes for good what has been in the Trash 7 days, at the start; before the expired come in", () => {
    const now = 30 * DAY;
    const notes = [
      note({ id: "gone", deleted: now - 7 * DAY }),
      note({ id: "stays", deleted: now - 6 * DAY }),
      note({ id: "expired", updated: now - 8 * DAY, expires: true }),
      note({ id: "live" }),
    ];
    const tidied = tidyAtStart(notes, now);
    expect(tidied.notes.map((n) => n.id)).toEqual(["stays", "expired", "live"]);
    expect(tidied).toMatchObject({ expired: 1, purged: 1 });
  });

  it("counts the days left in the Trash", () => {
    expect(trashDaysLeft(note({ deleted: 0 }), 0)).toBe(7);
    expect(trashDaysLeft(note({ deleted: 0 }), 6.5 * DAY)).toBe(1);
  });

  it("takes text saved again out of the Trash, rather than keeping it twice", () => {
    const notes = moveToTrash([note({ id: "a", text: "spec" })], "a", 5);
    const kept = keep(notes, "spec", 9);
    expect(kept.id).toBe("a");
    expect(kept.notes).toHaveLength(1);
    expect(kept.notes[0]).toMatchObject({ updated: 9 });
    expect(kept.notes[0]).not.toHaveProperty("deleted");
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
    const notes = [note({ id: "a", text: "x\ny", pinned: true }), note({ id: "b", title: "Named", expires: true }), note({ id: "c", deleted: 42 })];
    expect(deserialize(serialize(notes))).toEqual(notes);
    expect(deserialize(JSON.stringify({ notes: [{ id: "a", text: "t", updated: 5, deleted: "yes" }] }))![0]).not.toHaveProperty("deleted");
    // Only a true one is kept.
    expect(deserialize(JSON.stringify({ notes: [{ id: "a", text: "t", updated: 5, expires: "yes" }] }))![0]).not.toHaveProperty("expires");
    expect(deserialize("")).toEqual([]);
  });

  it("is null for a file it can't read, so that file isn't saved over", () => {
    expect(deserialize("{broken")).toBeNull();
    expect(deserialize('{"other":1}')).toBeNull();
  });

  it("keeps a note's language, and guesses one, once, for a note saved without (or with one no longer offered)", () => {
    const saved = JSON.stringify({ notes: [{ id: "a", text: "t", updated: 5, language: "javascript" }, { id: "b", text: "t", updated: 5, language: "sql" }] });
    expect(deserialize(saved)).toEqual([
      { id: "a", text: "t", updated: 5, created: 5, pinned: false, language: "javascript" },
      { id: "b", text: "t", updated: 5, created: 5, pinned: false, language: "text" },
    ]);
  });

  it("skips entries that aren't notes", () => {
    expect(deserialize(JSON.stringify({ notes: [{ id: "a", text: "t", updated: 5 }, { id: 1 }, null] }))).toEqual([{ id: "a", text: "t", updated: 5, created: 5, pinned: false, language: "text" }]);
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
    ["openapi: 3.0.3\ninfo:\n  title: Petstore", "openapi"],
    ["# spec\nswagger: '2.0'\npaths: {}", "openapi"],
    ['{\n  "openapi": "3.1.0",\n  "info": {}\n}', "openapi"],
    ['{"info": {"title": "x"}, "swagger": "2.0"}', "openapi"],
    ['{"openapi": true}', "json"],
    ["info:\n  openapi: 3.0.0", null],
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

describe("editedAgo", () => {
  const now = new Date(2026, 11, 6, 12).getTime();
  it("is short, and never in the future", () => {
    expect(editedAgo(now + 27_000, now)).toBe("just now");
    expect(editedAgo(now - 59_000, now)).toBe("just now");
    expect(editedAgo(now - 5 * 60_000, now)).toBe("5m");
    expect(editedAgo(now - 2 * 3_600_000, now)).toBe("2h");
    expect(editedAgo(now - 3 * 86_400_000, now)).toBe("3d");
    expect(editedAgo(new Date(2026, 10, 2).getTime(), now)).toBe("Nov 2");
    expect(editedAgo(new Date(2025, 10, 2).getTime(), now)).toBe("Nov 2, 2025");
  });
});
