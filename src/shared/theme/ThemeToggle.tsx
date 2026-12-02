import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";
import { Segmented } from "../ui";
import { type ThemePreference, applyTheme, loadTheme, saveTheme } from "./theme";

const OPTIONS = [
  { value: "system", label: "System", icon: <Monitor size={13} /> },
  { value: "light", label: "Light", icon: <Sun size={13} /> },
  { value: "dark", label: "Dark", icon: <Moon size={13} /> },
] as const;

export function ThemeToggle() {
  const [pref, setPref] = useState<ThemePreference>(loadTheme);

  const change = (next: ThemePreference) => {
    setPref(next);
    saveTheme(next);
    applyTheme(next);
  };

  return <Segmented label="Appearance" options={OPTIONS} value={pref} onChange={change} iconOnly />;
}
