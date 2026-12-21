import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import HuntersPath from "./HuntersPath";

vi.mock("@/hooks/useAudio", () => ({
  useAudio: () => ({
    playSound: vi.fn(),
    playMusic: vi.fn(),
    stopMusic: vi.fn(),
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

it.each([false, true])("loads the intended slot after upgrading a legacy mirrored save (explicit=%s)", (explicit) => {
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  try {
    const legacyMirror = localStorage.getItem("hunters-path-autosave")!;
    localStorage.setItem("hunters-path-save", legacyMirror);
    render(<HuntersPath />);
    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.click(screen.getByRole("button", { name: /^Settings/ }));
    if (explicit) fireEvent.click(screen.getByRole("button", { name: "Save Game" }));
    const manual = localStorage.getItem("hunters-path-checkpoint");
    if (explicit) expect(JSON.parse(manual!).gold).toBe(321);
    else expect(manual).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Combat" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh (250₲)" }));
    expect(screen.getByText("₲71")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1000));
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(JSON.parse(localStorage.getItem("hunters-path-autosave")!).gold).toBe(71);
    expect(localStorage.getItem("hunters-path-checkpoint")).toBe(manual);
    expect(localStorage.getItem("hunters-path-save")).toBe(legacyMirror);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    if (!screen.queryByRole("button", { name: "Load Game" })) {
      fireEvent.click(screen.getByRole("button", { name: /^Settings/ }));
    }
    fireEvent.click(screen.getByRole("button", { name: "Load Game" }));
    expect(screen.getByText(explicit ? "₲321" : "₲71")).toBeInTheDocument();
  } finally {
    visibility.mockRestore();
    vi.useRealTimers();
  }
}, 15000);

it.each(["{Enter}", " "])("starts a desktop gate from the keyboard with %j", async (key) => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  const user = userEvent.setup();
  render(<HuntersPath />);
  const gates = screen.getAllByRole("button", { name: /^Enter /i });
  const [firstGate] = gates;
  expect(firstGate).toBeEnabled();
  expect(firstGate).toHaveAccessibleDescription(/Power.*Recommended:.*EXP/);
  firstGate.focus();
  expect(firstGate).toHaveFocus();
  await user.keyboard(key);

  expect(screen.getByText("Click to skip")).toBeInTheDocument();
  expect(gates.every((gate) => (gate as HTMLButtonElement).disabled)).toBe(true);
});

it("opens and closes desktop item details from its focused inventory button", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  const user = userEvent.setup();
  render(<HuntersPath />);
  await user.click(screen.getByRole("button", { name: /^Inventory\s*1$/i }));

  const details = screen.getByRole("button", { name: "Details for Spare sword" });
  expect(details).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("20/100")).not.toBeInTheDocument();

  details.focus();
  await user.keyboard("{Enter}");
  expect(details).toHaveFocus();
  expect(details).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("20/100")).toBeVisible();

  await user.keyboard(" ");
  expect(details).toHaveFocus();
  expect(details).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("20/100")).not.toBeInTheDocument();
});

it("keeps mobile manual checkpoints available only outside a gate run", () => {
  render(<HuntersPath />);
  const openSettings = () => {
    fireEvent.click(screen.getByRole("button", { name: /Manage/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Settings/ }));
  };
  const save = () => screen.getByRole("button", { name: "Save Game" });
  const load = () => screen.getByRole("button", { name: "Load Game" });

  openSettings();
  expect(save()).toBeEnabled();
  expect(load()).toBeEnabled();

  fireEvent.click(screen.getByRole("button", { name: "Combat" }));
  fireEvent.click(screen.getAllByRole("button", { name: /~\d+ EXP/ })[0]);
  fireEvent.click(screen.getByText("Tap to skip"));
  openSettings();

  expect(save()).toBeDisabled();
  expect(load()).toBeDisabled();
  expect(screen.getByText("Finish the current gate before saving or loading.")).toBeInTheDocument();
});

it.each([true, false])("shows recovery before gameplay and restores a backup (mobile=%s)", (mobile) => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: mobile,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  const autosave = "hunters-path-autosave";
  const backup = "hunters-path-backup";
  const backupBytes = localStorage.getItem(autosave)!;
  localStorage.setItem(backup, backupBytes);
  localStorage.setItem(autosave, "{");

  render(<HuntersPath />);
  expect(screen.getByRole("heading", { name: "Save Data Corrupted" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Manage" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Start Fresh" })).toBeInTheDocument();
  expect(localStorage.getItem(autosave)).toBe("{");
  fireEvent.click(screen.getByRole("button", { name: "Load Backup" }));
  expect(localStorage.getItem(autosave)).toBe(backupBytes);
  expect(localStorage.getItem(backup)).toBe(backupBytes);
});

it.each([{}, { availableQuests: [{ id: "incomplete" }], completedQuests: [] }])(
  "rebuilds a malformed same-day daily quest cache (%j)",
  (lists) => {
    localStorage.removeItem("hunters-path-autosave");
    const key = "hunters-path-daily";
    const today = new Date().toDateString();
    localStorage.setItem(key, JSON.stringify({
      active: true, completed: false, penaltyArmed: false, questReputation: 0, lastResetDate: today,
      ...lists,
    }));

    render(<HuntersPath />);

    const restored = JSON.parse(localStorage.getItem(key)!);
    expect(restored).toMatchObject({ active: true, completedQuests: [], lastResetDate: today });
    expect(restored.availableQuests).toHaveLength(5);
    expect(restored.availableQuests[0]).toMatchObject({ difficulty: "easy" });
  },
);

it("preserves a valid same-day daily forfeit with empty quest lists", () => {
  localStorage.removeItem("hunters-path-autosave");
  const key = "hunters-path-daily";
  const before = JSON.stringify({
    active: false, completed: false, penaltyArmed: true, questReputation: 42,
    lastResetDate: new Date().toDateString(), availableQuests: [], completedQuests: [],
  });
  localStorage.setItem(key, before);

  render(<HuntersPath />);

  expect(localStorage.getItem(key)).toBe(before);
});
