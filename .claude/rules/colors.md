---
paths:
  - "src/**/*.{css,tsx}"
---

# Orange (the accent)

Tokens are in `src/styles/global.css`.

- One accent for the app's own controls: the logo orange; hierarchy comes from neutrals.
- Other colors are each module's choice where they carry meaning (e.g. OpenAPI's HTTP methods and status codes, code syntax, ok / warn / error). Use the tokens in `global.css` (`--code-*`, `--ok`, `--warn`, `--err`), not new hex values. The user decided this (2026-12).
- **At most one solid-orange control per screen**: its main action (`Button variant="primary"`). Everything else is the default button.
- `CopyButton` is primary by default; pass `primary={false}` when the screen's main action is another button. It turns plain by itself when there's nothing to copy.
- Selected rows and the active sidebar item use `--accent-soft`, not solid orange. Sidebar icons are `--muted`, orange only when active or hovered.
- Small orange text uses `--accent-text`; `--accent` is for icons, borders and focus.
