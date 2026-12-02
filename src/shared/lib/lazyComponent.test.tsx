import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { lazyComponent, useLazyComponent } from "./lazyComponent";

describe("lazyComponent", () => {
  it("loads the chunk once and exposes the component afterwards", async () => {
    const Comp = () => null;
    const factory = vi.fn(async () => Comp);
    const view = lazyComponent(factory);

    expect(view.loaded).toBeNull();
    expect(factory).not.toHaveBeenCalled(); // nothing loads until asked

    const [a, b] = await Promise.all([view.load(), view.load()]);
    expect(a).toBe(Comp);
    expect(b).toBe(Comp);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(view.loaded).toBe(Comp);
  });
});

describe("useLazyComponent", () => {
  const Hello = ({ name }: { name: string }) => <span>hi {name}</span>;
  function Host({ lazy, enabled }: { lazy: ReturnType<typeof lazyComponent<{ name: string }>>; enabled?: boolean }) {
    const C = useLazyComponent(lazy, enabled);
    return C ? <C name="dev" /> : <span>loading</span>;
  }

  it("renders a placeholder, then the component once loaded", async () => {
    render(<Host lazy={lazyComponent(async () => Hello)} />);
    expect(screen.getByText("loading")).toBeInTheDocument();
    expect(await screen.findByText("hi dev")).toBeInTheDocument();
  });

  it("does not load until enabled", async () => {
    const factory = vi.fn(async () => Hello);
    const lazy = lazyComponent(factory);
    const { rerender } = render(<Host lazy={lazy} enabled={false} />);
    await new Promise((r) => setTimeout(r, 10));
    expect(factory).not.toHaveBeenCalled();
    rerender(<Host lazy={lazy} enabled />);
    expect(await screen.findByText("hi dev")).toBeInTheDocument();
  });

  it("renders synchronously when already loaded", async () => {
    const lazy = lazyComponent(async () => Hello);
    await lazy.load();
    render(<Host lazy={lazy} />);
    expect(screen.getByText("hi dev")).toBeInTheDocument();
  });
});
