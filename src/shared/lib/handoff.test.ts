import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { onSendToTool, sendToTool, useReceive } from "./handoff";

describe("handoff", () => {
  it("gives text to an open tool and tells the app which one", () => {
    const opened = vi.fn();
    const stop = onSendToTool(opened);
    const receive = vi.fn();
    renderHook(() => useReceive("json", receive));
    sendToTool("json", "{}");
    expect(receive).toHaveBeenCalledWith("{}");
    expect(opened).toHaveBeenCalledWith("json", true);
    stop();
  });

  it("keeps the text for a tool that isn't open yet, once", () => {
    sendToTool("url", "https://a.com");
    const receive = vi.fn();
    renderHook(() => useReceive("url", receive));
    expect(receive).toHaveBeenCalledWith("https://a.com");
    const again = vi.fn();
    renderHook(() => useReceive("url", again));
    expect(again).not.toHaveBeenCalled();
  });
});
