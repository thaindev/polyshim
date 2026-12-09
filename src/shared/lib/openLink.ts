import { openUrl } from "@tauri-apps/plugin-opener";

/** What may be opened outside the app: web pages and mail, as the opener's scope allows. */
const OPENABLE = /^(?:https?:\/\/\S|mailto:\S)/i;

export function canOpen(url: string): boolean {
  return OPENABLE.test(url.trim());
}

/** Opens `url` in the default browser (or mail app). Nothing else is opened: no files, no apps. */
export function openLink(url: string): boolean {
  if (!canOpen(url)) return false;
  void openUrl(url.trim()).catch(() => undefined);
  return true;
}
