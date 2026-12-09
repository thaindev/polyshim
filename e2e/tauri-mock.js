// Loaded before the app in UI tests: stands in for Tauri's IPC so the app runs
// in a plain browser. The cURL tool calls no backend; notes are kept in
// localStorage; JSON is formatted by the browser (beautify and minify only); other
// calls get null.
window.__TAURI_INTERNALS__ = {
  invoke: async (cmd, args, options) => {
    // Links opened in the browser: kept for tests to read.
    if (cmd === "plugin:opener|open_url") return void (window.__opened ??= []).push(args.url);
    if (cmd === "notes_load") return localStorage.getItem("e2e:notes") ?? "";
    if (cmd === "notes_save") return void localStorage.setItem("e2e:notes", args.data);
    if (cmd === "json_format") {
      const text = new TextDecoder().decode(args);
      let value;
      try {
        value = JSON.parse(text);
      } catch (e) {
        throw { code: "invalidJson", message: String(e.message), line: 1, column: 1 };
      }
      const out = JSON.stringify(value, null, options.headers["x-json-mode"] === "minify" ? 0 : 2);
      return new TextEncoder().encode(out).buffer;
    }
    return null;
  },
  transformCallback: () => 0,
  metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
};
