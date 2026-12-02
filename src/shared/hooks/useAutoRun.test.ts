import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshResult, isPending, lastResult, useAutoRun } from "./useAutoRun";

describe("useAutoRun", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const settle = async () => {
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
  };

  it("stays idle without a request", async () => {
    const run = vi.fn();
    const { result } = renderHook(() => useAutoRun(null, run));
    await settle();
    expect(result.current).toEqual({ status: "idle" });
    expect(run).not.toHaveBeenCalled();
  });

  it("runs the settled request and reports success", async () => {
    const run = vi.fn((r: string) => Promise.resolve(r.toUpperCase()));
    const { result } = renderHook(() => useAutoRun("abc", run));
    await settle();
    expect(run).toHaveBeenCalledWith("abc");
    expect(lastResult(result.current)).toBe("ABC");
    expect(result.current).toMatchObject({ status: "success", request: "abc" });
  });

  it("normalizes rejections into tool errors", async () => {
    const run = vi.fn(() => Promise.reject("boom"));
    const { result } = renderHook(() => useAutoRun("x", run));
    await settle();
    expect(result.current).toEqual({ status: "error", error: { code: "internal", message: "boom" } });
  });

  it("drops responses from superseded requests", async () => {
    let resolveFirst!: (v: string) => void;
    const run = vi
      .fn<(r: string) => Promise<string>>()
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockImplementationOnce(() => Promise.resolve("second"));
    const { result, rerender } = renderHook(({ req }) => useAutoRun(req, run), { initialProps: { req: "a" } });
    await settle();
    rerender({ req: "b" });
    await settle();
    await act(async () => resolveFirst("first"));
    expect(lastResult(result.current)).toBe("second");
  });

  it("keeps one run in flight and runs only the latest request settled meanwhile", async () => {
    const resolvers: ((v: string) => void)[] = [];
    const run = vi.fn((r: string) => new Promise<string>((res) => resolvers.push(() => res(r.toUpperCase()))));
    const { result, rerender } = renderHook(({ req }) => useAutoRun(req, run), { initialProps: { req: "a" } });
    await settle();
    rerender({ req: "b" });
    await settle();
    rerender({ req: "c" });
    await settle();
    expect(run.mock.calls).toEqual([["a"]]);
    expect(result.current.status).toBe("running");

    await act(async () => resolvers[0]("A"));
    expect(run.mock.calls).toEqual([["a"], ["c"]]);
    expect(result.current.status).toBe("running");

    await act(async () => resolvers[1]("C"));
    expect(result.current).toMatchObject({ status: "success", result: "C", request: "c" });
  });

  it("drops an in-flight result once the input is cleared", async () => {
    let resolve!: (v: string) => void;
    const run = vi.fn(() => new Promise<string>((r) => (resolve = r)));
    const { result, rerender } = renderHook(({ req }: { req: string | null }) => useAutoRun(req, run), {
      initialProps: { req: "a" as string | null },
    });
    await settle();
    rerender({ req: null });
    await settle();
    await act(async () => resolve("A"));
    expect(result.current).toEqual({ status: "idle" });
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("keeps the last result while later requests queue behind a slow run", async () => {
    const resolvers: (() => void)[] = [];
    const run = vi.fn((r: string) => new Promise<string>((res) => resolvers.push(() => res(r.toUpperCase()))));
    const { result, rerender } = renderHook(({ req }) => useAutoRun(req, run), { initialProps: { req: "a" } });
    await settle();
    await act(async () => resolvers[0]());
    rerender({ req: "b" });
    await settle();
    rerender({ req: "c" });
    await settle();
    expect(result.current).toEqual({ status: "running", last: "A" });
  });

  it("marks the shown result stale until the current request has its own", async () => {
    const run = vi.fn((r: string) => Promise.resolve(r.toUpperCase()));
    const { result, rerender } = renderHook(({ req }) => useAutoRun(req, run), { initialProps: { req: "a" } });
    await settle();
    expect(freshResult(result.current, "a")).toBe("A");
    expect(isPending(result.current, "a")).toBe(false);

    rerender({ req: "b" }); // debouncing: state still holds a's result
    expect(lastResult(result.current)).toBe("A");
    expect(freshResult(result.current, "b")).toBeNull();
    expect(isPending(result.current, "b")).toBe(true);

    await settle();
    expect(freshResult(result.current, "b")).toBe("B");
    expect(isPending(result.current, "b")).toBe(false);
    expect(isPending(result.current, null)).toBe(false);
  });
});
