// Loaded before the app in UI tests: stands in for Tauri's IPC so the app runs
// in a plain browser. The cURL tool calls no backend; Scratch notes are kept in
// localStorage; other calls get null.
window.__TAURI_INTERNALS__ = {
  invoke: async (cmd, args) => {
    if (cmd === "notes_load") return localStorage.getItem("e2e:notes") ?? "";
    if (cmd === "notes_save") return void localStorage.setItem("e2e:notes", args.data);
    return null;
  },
  transformCallback: () => 0,
  metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
};
