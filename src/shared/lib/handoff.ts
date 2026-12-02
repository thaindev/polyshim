// Sending text from one tool to another (Scratch → JSON …): the app opens the
// tool, and the tool takes the text as its input, whether it was open already or
// mounts because of it.

import { useEffect, useRef } from "react";

const pending = new Map<string, string>();
const listeners = new Set<(toolId: string, open: boolean) => void>();

/** `open: false` keeps the user where they are (Save to Scratch); the tool still gets the text. */
export function sendToTool(toolId: string, text: string, { open = true } = {}): void {
  pending.set(toolId, text);
  for (const listener of [...listeners]) listener(toolId, open);
}

/** Called for each tool something is sent to: the app opens it, or loads it in the background. */
export function onSendToTool(listener: (toolId: string, open: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** In a tool: `receive` gets the text sent to it. */
export function useReceive(toolId: string, receive: (text: string) => void): void {
  const ref = useRef(receive);
  ref.current = receive;
  useEffect(() => {
    const take = () => {
      const text = pending.get(toolId);
      if (text === undefined) return;
      pending.delete(toolId);
      ref.current(text);
    };
    take();
    return onSendToTool((id) => id === toolId && take());
  }, [toolId]);
}
