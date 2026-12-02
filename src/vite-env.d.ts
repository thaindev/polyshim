/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set only for measurement builds: "startup" or "bench" (see scripts/measure.mjs). */
  readonly VITE_POLYSHIM_MEASURE?: string;
}
