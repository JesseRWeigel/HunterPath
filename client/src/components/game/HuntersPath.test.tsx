import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import HuntersPath from "./HuntersPath";

vi.mock("@/hooks/useAudio", () => ({
  useAudio: () => ({
    soundEnabled: false,
    musicEnabled: false,
    volume: 0,
  }),
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  localStorage.setItem("hunters-path-tutorial-complete", "true");
  localStorage.setItem("hunters-path-login-streak", JSON.stringify({ streak: 1, lastLogin: new Date().toDateString() }));
  localStorage.setItem("hunters-path-autosave", JSON.stringify({
    player: {
      ...createInitialPlayer(),
      level: 50,
      exp: 25,
      keys: 3,
      points: 0,
      inv: [{ id: "spare", name: "Spare sword", type: "equipment", rarity: "common", quality: 20 }],
    },
    gold: 321,
  }));
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("requires mobile rebirth confirmation before resetting progress", async () => {
  const user = userEvent.setup();
  render(<HuntersPath />);
  await user.click(screen.getByRole("button", { name: "Manage" }));
  await user.click(screen.getByRole("button", { name: /^Settings/ }));
  const rebirth = () => screen.getByRole("button", { name: /rebirth.*level 50/i });
  const inventory = () => screen.queryByRole("button", { name: /inventory \(1\)/i });

  expect(screen.getByText("₲321")).toBeInTheDocument();
  expect(screen.getByText("🔑3")).toBeInTheDocument();
  await user.click(rebirth());

  // Opening the dialog must not commit the reset.
  expect(screen.getByText("₲321")).toBeInTheDocument();
  expect(screen.getByText("🔑3")).toBeInTheDocument();
  const dialog = () => within(screen.getByRole("dialog", { name: /rebirth/i }));
  expect(dialog().getByText(/unequipped inventory/i)).toBeInTheDocument();
  expect(dialog().getByText(/experience toward the next level/i)).toBeInTheDocument();
  await user.click(dialog().getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog", { name: /rebirth/i })).not.toBeInTheDocument();
  expect(screen.getByText("₲321")).toBeInTheDocument();
  expect(screen.getByText("🔑3")).toBeInTheDocument();

  expect(inventory()).toBeInTheDocument();

  await user.click(rebirth());
  await user.click(dialog().getByRole("button", { name: "Confirm Rebirth" }));
  expect(screen.queryByRole("dialog", { name: /rebirth/i })).not.toBeInTheDocument();
  expect(screen.getByText("₲50")).toBeInTheDocument();
  expect(screen.getByText("🔑0")).toBeInTheDocument();
  expect(screen.getByText("⚡500")).toBeInTheDocument();
  expect(inventory()).not.toBeInTheDocument();
});

it("keeps the desktop confirmation and lists the same costs", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  const user = userEvent.setup();
  render(<HuntersPath />);
  await user.click(screen.getByRole("button", { name: "Rebirth" }));

  const dialog = within(screen.getByRole("dialog", { name: /rebirth/i }));
  expect(dialog.getByText(/unequipped inventory/i)).toBeInTheDocument();
  expect(dialog.getByText(/experience toward the next level/i)).toBeInTheDocument();
  await user.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog", { name: /rebirth/i })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Rebirth" })).toBeInTheDocument();
});

it.each([
  { mobile: true, level: 50, gold: 321, cost: 250 },
  { mobile: false, level: 1, gold: 25, cost: 10 },
])("shows and charges the real gate refresh price on mobile=$mobile", async ({ mobile, level, gold, cost }) => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: mobile,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  localStorage.setItem("hunters-path-autosave", JSON.stringify({
    player: { ...createInitialPlayer(), level },
    gold,
  }));

  const user = userEvent.setup();
  render(<HuntersPath />);
  const refresh = screen.getByRole("button", { name: `Refresh${mobile ? "" : " Gates"} (${cost}₲)` });

  expect(refresh).toBeEnabled();
  await user.click(refresh);
  const remainingGold = gold - cost;
  const balance = mobile
    ? screen.getByText(`₲${remainingGold}`, { exact: true })
    : screen.getByText((_, element) =>
        element?.tagName === "SPAN" &&
        element.textContent === String(remainingGold) &&
        element.nextElementSibling?.textContent === "₲"
      );
  expect(balance).toBeInTheDocument();
  if (gold - cost < cost) expect(refresh).toBeDisabled();
});

it("disables desktop gate refresh when the level-scaled cost exceeds the balance", () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  localStorage.setItem("hunters-path-autosave", JSON.stringify({
    player: { ...createInitialPlayer(), level: 50 },
    gold: 249,
  }));
  render(<HuntersPath />);
  expect(screen.getByRole("button", { name: "Refresh Gates (250₲)" })).toBeDisabled();
});

it.each([
  { gold: 0, expected: 0 },
  { gold: undefined, expected: 50 },
])("restores an autosaved gold balance of $gold as $expected", ({ gold, expected }) => {
  localStorage.setItem("hunters-path-autosave", JSON.stringify({
    player: createInitialPlayer(),
    gold,
  }));
  render(<HuntersPath />);

  expect(screen.getByText(`₲${expected}`)).toBeInTheDocument();
});
