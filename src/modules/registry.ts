import { codecModule } from "./codec";
import { colorModule } from "./color";
import { curlModule } from "./curl";
import { dataModule } from "./data";
import { diffModule } from "./diff";
import { encryptionModule } from "./encryption";
import { hashModule } from "./hash";
import { jsonModule } from "./json";
import { jwtModule } from "./jwt";
import { numberModule } from "./number";
import { openApiModule } from "./openapi";
import { regexModule } from "./regex";
import { notesModule } from "./notes";
import { timeModule } from "./time";
import { urlModule } from "./url";
import { uuidModule } from "./uuid";
import type { ToolGroup, ToolModule } from "./types";

/** Sidebar order. */
export const GROUPS: readonly ToolGroup[] = [
  { id: "workspace", title: "Workspace" },
  { id: "crypto", title: "Crypto" },
  { id: "encoding", title: "Encoding" },
  { id: "format", title: "Format" },
  { id: "generators", title: "Generators" },
];

/**
 * Every tool in the app. To add one: create `src/modules/<name>/index.ts`
 * exporting a `ToolModule`, then list it here.
 */
export const MODULES: readonly ToolModule[] = [
  notesModule,
  encryptionModule,
  hashModule,
  jwtModule,
  codecModule,
  numberModule,
  urlModule,
  curlModule,
  jsonModule,
  dataModule,
  openApiModule,
  diffModule,
  regexModule,
  timeModule,
  colorModule,
  uuidModule,
];

export interface GroupedModules {
  group: ToolGroup;
  modules: ToolModule[];
}

/** Groups modules in sidebar order, dropping groups with no match for `query`. */
export function groupModules(modules: readonly ToolModule[], query = ""): GroupedModules[] {
  const q = query.trim().toLowerCase();
  const matches = (m: ToolModule) =>
    !q || [m.title, m.description, ...(m.keywords ?? [])].some((s) => s.toLowerCase().includes(q));

  return GROUPS.map((group) => ({
    group,
    modules: modules.filter((m) => m.group === group.id && matches(m)),
  })).filter((g) => g.modules.length > 0);
}

export function isAvailable(m: ToolModule): boolean {
  return m.view !== undefined;
}
