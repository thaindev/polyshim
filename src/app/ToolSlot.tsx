import { memo, useEffect, useMemo } from "react";
import { MEASURE_MODE, mark } from "../measure/marks";
import { ToolReadyProbe } from "../measure/ToolReadyProbe";
import type { ToolModule } from "../modules/types";
import { ActiveToolContext } from "../shared/hooks/useIsActiveTool";
import { notifyToolRendered } from "./revealWindow";
import { ToolErrorBoundary } from "./ToolErrorBoundary";
import { useLazyComponent } from "../shared/lib/lazyComponent";
import styles from "./App.module.css";

/**
 * Hosts one opened tool. Inactive tools stay mounted but hidden, so their
 * data survives switching (in memory only; nothing is written to disk).
 */
export const ToolSlot = memo(function ToolSlot({ module, active }: { module: ToolModule; active: boolean }) {
  const View = useLazyComponent(module.view!);
  useEffect(() => {
    if (MEASURE_MODE && !View) mark("toolLoadStarted");
    // Mount-only mark for measurement builds.
  }, []);
  // The hidden window is revealed once a tool is in the DOM (see revealWindow.ts).
  useEffect(() => {
    if (View) notifyToolRendered();
  }, [View]);

  // Same element on every render, so toggling `active` does not re-render the tool itself;
  // only consumers of `useIsActiveTool` update.
  const content = useMemo(
    () =>
      View && (
        <ToolErrorBoundary title={module.title}>
          <View />
          {MEASURE_MODE && <ToolReadyProbe />}
        </ToolErrorBoundary>
      ),
    [View, module.title],
  );

  return (
    <div className={styles.slot} hidden={!active} data-tool={module.id}>
      <ActiveToolContext.Provider value={active}>{content}</ActiveToolContext.Provider>
    </div>
  );
});
