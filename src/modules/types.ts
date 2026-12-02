import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { type LazyComponent, lazyComponent } from "../shared/lib/lazyComponent";

export type ToolGroupId = "crypto" | "encoding" | "format" | "generators" | "workspace";

export interface ToolGroup {
  id: ToolGroupId;
  title: string;
}

export interface ToolModule {
  /** Stable id, also used to remember the last opened tool. */
  id: string;
  title: string;
  description: string;
  group: ToolGroupId;
  /** Sidebar icon (https://lucide.dev/icons). */
  icon: LucideIcon;
  /** Extra search terms. */
  keywords?: string[];
  /** Lazily loaded view (see `lazyView`). Omit to list the tool as "coming soon". */
  view?: LazyView;
}

/** Code-split tool view; see `lazyComponent` for why this is not React.lazy. */
export type LazyView = LazyComponent<object>;

export function lazyView(factory: () => Promise<{ default: ComponentType }>): LazyView {
  return lazyComponent(() => factory().then((m) => m.default));
}
