import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import { generateDailyQuests } from "@/lib/game/questSystem";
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

it.each([
  { lastQuest: false, exp: 95, levelsUp: true },
  { lastQuest: true, exp: 95, levelsUp: true },
  { lastQuest: false, exp: 70, levelsUp: false },
])("applies daily quest EXP through the normal level path ($lastQuest, $exp)", ({ lastQuest, exp, levelsUp }) => {
  const quests = generateDailyQuests(1, 0);
  const resource = quests.find((quest) => quest.type === "skill")!;
  const completed = lastQuest ? quests.filter((quest) => quest.id !== resource.id) : [];
  const daily = {
    active: true, completed: false, penaltyArmed: false, questReputation: 0,
    lastResetDate: new Date().toDateString(),
    availableQuests: quests.map((quest) => completed.includes(quest) ? { ...quest, have: quest.need } : quest),
    completedQuests: completed.map((quest) => quest.id),
  };
  localStorage.setItem("hunters-path-daily", JSON.stringify(daily));
  localStorage.setItem("hunters-path-autosave", JSON.stringify({
    daily,
    player: {
      ...createInitialPlayer(), exp, hp: 10, mp: 0,
      inv: [{ id: "quest-potion", name: "Healing Potion", type: "potion", rarity: "common", quality: 50 }],
    },
    gold: 50,
  }));
  render(<HuntersPath />);
  fireEvent.click(screen.getByRole("button", { name: "Combat" }));
  expect(screen.getByText("Hunter Lv1")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Potion (1)" }));

  expect(screen.getByText(`Hunter Lv${levelsUp ? 2 : 1}`)).toBeInTheDocument();
  if (levelsUp) {
    expect(screen.getByText("LEVEL UP!")).toBeInTheDocument();
    expect(screen.getByText("+5 Stat Points Available!")).toBeInTheDocument();
  } else {
    expect(screen.queryByText("LEVEL UP!")).not.toBeInTheDocument();
  }
  expect(screen.getByText(`₲${50 + resource.goldReward}`)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Potion (1)" })).not.toBeInTheDocument();

  // Use the normal visibility-change save so experience, quest rewards, and
  // level stats are verified in the same durable game state.
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  try {
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    const saved = JSON.parse(localStorage.getItem("hunters-path-autosave")!);
    expect(saved.player).toMatchObject({
      exp: exp + resource.expReward - (levelsUp ? 100 : 0),
      level: levelsUp ? 2 : 1,
      expNext: levelsUp ? 135 : 100,
      points: levelsUp ? 10 : 5,
      maxHp: levelsUp ? 110 : 100,
      maxMp: levelsUp ? 55 : 50,
      hp: levelsUp ? 66 : 60,
      mp: levelsUp ? 27 : 15,
      inv: [],
    });
    expect(saved.gold).toBe(50 + resource.goldReward);
    expect(saved.daily.completed).toBe(lastQuest);
    expect(saved.daily.completedQuests.filter((id: string) => id === resource.id)).toHaveLength(1);
  } finally {
    visibility.mockRestore();
  }
});

it("caps batched mobile stat allocations at the remaining point balance", () => {
  localStorage.setItem("hunters-path-autosave", JSON.stringify({
    player: { ...createInitialPlayer(), points: 6 },
    gold: 50,
  }));
  render(<HuntersPath />);
  fireEvent.click(screen.getByRole("button", { name: /^Manage/ }));
  const strength = screen.getByRole("button", { name: "Allocate 5 points to STR" });
  const agility = screen.getByRole("button", { name: "Allocate 5 points to AGI" });
  act(() => {
    fireEvent.click(strength);
    fireEvent.click(agility);
  });

  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  try {
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    const saved = JSON.parse(localStorage.getItem("hunters-path-autosave")!);
    expect(saved.player).toMatchObject({ points: 0, stats: { STR: 10, AGI: 6 } });
    expect(strength).toBeDisabled();
    expect(agility).toBeDisabled();
  } finally {
    visibility.mockRestore();
  }
});

it("spends earned points once in the level-up celebration", () => {
  const quests = generateDailyQuests(1, 0);
  const daily = {
    active: true, completed: false, penaltyArmed: false, questReputation: 0,
    lastResetDate: new Date().toDateString(), availableQuests: quests, completedQuests: [],
  };
  localStorage.setItem("hunters-path-daily", JSON.stringify(daily));
  localStorage.setItem("hunters-path-autosave", JSON.stringify({
    daily, player: {
      ...createInitialPlayer(), exp: 95, points: 0,
      inv: [{ id: "potion", name: "Healing Potion", type: "potion", rarity: "common", quality: 50 }],
    }, gold: 50,
  }));
  vi.useFakeTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  try {
    render(<HuntersPath />);
    fireEvent.click(screen.getByRole("button", { name: "Combat" }));
    fireEvent.click(screen.getByRole("button", { name: "Potion (1)" }));
    expect(screen.getByText("LEVEL UP!")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(3000));
    const heading = screen.getByRole("heading", { name: "Allocate Your Stat Points" });
    const [strength, agility] = within(heading.parentElement!).getAllByRole("button", { name: "+" });
    act(() => {
      for (let i = 0; i < 4; i++) fireEvent.click(strength);
      fireEvent.click(agility);
      fireEvent.click(agility);
    });
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    const saved = JSON.parse(localStorage.getItem("hunters-path-autosave")!);
    expect(saved.player).toMatchObject({ points: 0, stats: { STR: 9, AGI: 6 } });
    expect(strength).toBeDisabled();
    expect(agility).toBeDisabled();
  } finally {
    visibility.mockRestore();
    vi.useRealTimers();
  }
});

it.each([true, false])("shows offline and daily login rewards in order on mobile=%s", (mobile) => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: mobile,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
  localStorage.removeItem("hunters-path-login-streak");
  localStorage.setItem("hunters-path-autosave", JSON.stringify({
    player: createInitialPlayer(),
    gold: 50,
    lastSaved: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  }));

  try {
    render(<HuntersPath />);
    const offline = screen.getByRole("dialog", { name: /Welcome Back!/i });
    expect(within(offline).getByText("+50 EXP")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.queryByRole("dialog", { name: /Daily Login Reward/i })).not.toBeInTheDocument();

    fireEvent.click(within(offline).getByRole("button", { name: /Claim & Continue!/i }));
    const login = screen.getByRole("dialog", { name: /Daily Login Reward/i });
    expect(within(login).getByText("+150 EXP")).toBeInTheDocument();
    fireEvent.click(within(login).getByRole("button", { name: "Claim!" }));
    expect(screen.queryByRole("dialog", { name: /Daily Login Reward/i })).not.toBeInTheDocument();

    act(() => vi.advanceTimersByTime(1000));
    const saved = JSON.parse(localStorage.getItem("hunters-path-autosave")!);
    expect(saved.gold).toBe(151);
    expect(saved.player.level).toBe(2);
    expect(saved.player.exp).toBe(100);
  } finally {
    vi.useRealTimers();
  }
});

it.each([0, 1])("lets mobile players with prestige points buy upgrades and saves the exact balance (rebirths=%s)", (rebirths) => {
  localStorage.setItem("hunters-path-prestige-upgrades", JSON.stringify({ fatigue_resist: 5 }));
  localStorage.setItem("hunters-path-autosave", JSON.stringify({
    player: { ...createInitialPlayer(), level: 50, rebirths, prestigePoints: 100 },
    gold: 50,
  }));
  render(<HuntersPath />);
  fireEvent.click(screen.getByRole("button", { name: /^Manage/ }));
  fireEvent.click(screen.getByRole("button", { name: /^Prestige Shop/ }));
  const scholar = () => screen.getByRole("button", { name: /Buy Eternal Scholar/ });
  expect(scholar()).toHaveAccessibleName("Buy Eternal Scholar for 50 PP");
  expect(screen.getByRole("button", { name: /Ironwill.*max/i })).toBeDisabled();
  expect(screen.getByRole("button", { name: /Buy Spirit Whisperer/ })).toBeDisabled();
  fireEvent.click(scholar());
  expect(scholar()).toHaveAccessibleName("Buy Eternal Scholar for 100 PP");
  expect(scholar()).toBeDisabled();
  expect(screen.getByText("⚡50")).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem("hunters-path-prestige-upgrades")!)).toEqual({ fatigue_resist: 5, exp_boost: 1 });
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  try {
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(JSON.parse(localStorage.getItem("hunters-path-autosave")!).player.prestigePoints).toBe(50);
  } finally {
    visibility.mockRestore();
  }
});
