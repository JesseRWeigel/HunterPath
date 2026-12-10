import { render, screen, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { LogTab } from "./LogTab";

it("only offers forfeiting while today's quest is unfinished and active", () => {
  const forfeit = vi.fn();
  const props = { log: [], player: { level: 1 }, onForfeitDaily: forfeit };
  const { rerender } = render(<LogTab {...props} daily={{ active: true, completed: true }} />);
  expect(screen.getByText("All quests complete! Rewards claimed.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Forfeit" })).toBeNull();

  rerender(<LogTab {...props} daily={{ active: true, completed: false }} />);
  fireEvent.click(screen.getByRole("button", { name: "Forfeit" }));
  expect(forfeit).toHaveBeenCalledOnce();

  rerender(<LogTab {...props} daily={{ active: false, completed: false, penaltyArmed: true }} />);
  expect(screen.queryByRole("button", { name: "Forfeit" })).toBeNull();
  expect(screen.getByText("Forfeited")).toBeVisible();
});
