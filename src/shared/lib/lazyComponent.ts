import { type ComponentType, useEffect, useState } from "react";

/**
 * Code-split component without React.lazy + Suspense. React throttles
 * revealing suspended content by ~300 ms, which delayed the first tool on
 * every launch even though chunks load in a few ms. Load explicitly instead,
 * render a placeholder meanwhile, and render synchronously once loaded.
 */
export interface LazyComponent<P> {
  /** Loads the chunk once; later calls return the same promise. */
  load(): Promise<ComponentType<P>>;
  /** The component once loaded, else null. */
  readonly loaded: ComponentType<P> | null;
}

export function lazyComponent<P>(factory: () => Promise<ComponentType<P>>): LazyComponent<P> {
  let promise: Promise<ComponentType<P>> | null = null;
  let loaded: ComponentType<P> | null = null;
  return {
    load: () =>
      (promise ??= factory().then((component) => {
        loaded = component;
        return component;
      })),
    get loaded() {
      return loaded;
    },
  };
}

/** The component, or null until loaded. Starts loading once `enabled`. */
export function useLazyComponent<P>(lazy: LazyComponent<P>, enabled = true): ComponentType<P> | null {
  const [component, setComponent] = useState<ComponentType<P> | null>(() => lazy.loaded);

  useEffect(() => {
    if (component || !enabled) return;
    let cancelled = false;
    void lazy.load().then((c) => !cancelled && setComponent(() => c));
    return () => {
      cancelled = true;
    };
  }, [component, enabled, lazy]);

  return component;
}
