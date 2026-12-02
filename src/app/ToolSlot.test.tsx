import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Hash } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { type ToolModule, lazyView } from "../modules/types";
import { useIsActiveTool } from "../shared/hooks/useIsActiveTool";
import { ToolSlot } from "./ToolSlot";

let renders = 0;

function Probe() {
  renders++;
  return <ActiveLabel />;
}

function ActiveLabel() {
  return <span>{useIsActiveTool() ? "active" : "inactive"}</span>;
}

const probeModule: ToolModule = {
  id: "probe",
  title: "Probe",
  description: "",
  group: "crypto",
  icon: Hash,
  view: lazyView(async () => ({ default: Probe })),
};

describe("ToolSlot", () => {
  it("hides an inactive tool without re-rendering it", async () => {
    renders = 0;
    const { container, rerender } = render(<ToolSlot module={probeModule} active />);
    expect(await screen.findByText("active")).toBeInTheDocument();
    const rendersWhenShown = renders;

    rerender(<ToolSlot module={probeModule} active={false} />);
    expect(container.firstElementChild).toHaveAttribute("hidden");
    expect(screen.getByText("inactive", { selector: "span" })).not.toBeVisible();
    expect(renders).toBe(rendersWhenShown); // only the hook consumer updated
  });

  it("renders an already-loaded tool on the first render", async () => {
    await probeModule.view!.load();
    render(<ToolSlot module={probeModule} active />);
    expect(screen.getByText("active")).toBeInTheDocument(); // synchronous: no loading gap
  });

  it("contains a crashing tool and can reload it", async () => {
    let crash = true;
    function Crashy() {
      if (crash) throw new Error("boom");
      return <span>recovered</span>;
    }
    const crashyModule: ToolModule = { ...probeModule, id: "crashy", title: "Crashy", view: lazyView(async () => ({ default: Crashy })) };
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <>
        <ToolSlot module={crashyModule} active />
        <p>sidebar still here</p>
      </>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    expect(screen.getByText("sidebar still here")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Crashy" })).toBeInTheDocument();

    crash = false;
    await userEvent.click(screen.getByRole("button", { name: "Reload tool" }));
    expect(screen.getByText("recovered")).toBeInTheDocument();
    vi.mocked(console.error).mockRestore();
  });

  it("defaults to active outside a slot", () => {
    render(<ActiveLabel />);
    expect(screen.getByText("active")).toBeInTheDocument();
  });
});
