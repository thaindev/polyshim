---
paths:
  - "src/**/*.{css,tsx}"
---

# Orange (the accent)

Tokens are in `src/styles/global.css`.

- One accent: the logo orange. No secondary color; hierarchy comes from neutrals.
- **At most one solid-orange control per screen**: its main action (`Button variant="primary"`). Everything else is the default button.
- `CopyButton` is primary by default; pass `primary={false}` when the screen's main action is another button. It turns plain by itself when there's nothing to copy.
- Selected rows and the active sidebar item use `--accent-soft`, not solid orange. Sidebar icons are `--muted`, orange only when active or hovered.
- Small orange text uses `--accent-text`; `--accent` is for icons, borders and focus.
