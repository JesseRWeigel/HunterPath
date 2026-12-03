import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import { initialGameTime } from "@/lib/game/questSystem";
import { useSaveSystem } from "./useSaveSystem";

const AUTOSAVE = "hunters-path-autosave";
const SAVE = "hunters-path-save";
const BACKUP = "hunters-path-backup";

function renderSaveSystem() {
  const logPush = vi.fn();
  const setShowRecovery = vi.fn();
  const state = {
    player: createInitialPlayer(),
    gates: [],
    gold: 50,
    daily: {
      active: true,
      availableQuests: [],
      completedQuests: [],
      completed: false,
      penaltyArmed: false,
      questReputation: 0,
    },
    gameTime: initialGameTime(),
  };
  const hook = renderHook(() =>
    useSaveSystem({
      state,
      setters: {
        setPlayer: vi.fn(),
        setGates: vi.fn(),
        setGold: vi.fn(),
        setDaily: vi.fn(),
        setGameTime: vi.fn(),
        setLog: vi.fn(),
        setOfflineGains: vi.fn(),
        setShowRecovery,
      },
      logPush,
    }),
  );
  return { ...hook, logPush, setShowRecovery };
}

describe("save recovery", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it.each([
    ["broken JSON", "{"],
    ["empty JSON", ""],
    ["missing player", JSON.stringify({ gold: 123 })],
    [
      "failed migration",
      JSON.stringify({ player: { ...createInitialPlayer(), spirits: {} } }),
    ],
  ])("does not erase the good backups during recovery after %s", (_reason, broken) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const backup = JSON.stringify({ player: { ...createInitialPlayer(), level: 12 }, gold: 123 });
    const manual = JSON.stringify({ player: { ...createInitialPlayer(), level: 13 }, gold: 140 });
    localStorage.setItem(AUTOSAVE, broken);
    localStorage.setItem(BACKUP, backup);
    localStorage.setItem(SAVE, manual);

    const { result, logPush, setShowRecovery } = renderSaveSystem();
    expect(setShowRecovery).toHaveBeenCalledWith(true);

    const expectRecoverySaveUntouched = () => {
      expect(localStorage.getItem(BACKUP)).toBe(backup);
      expect(localStorage.getItem(SAVE)).toBe(manual);
      expect(localStorage.getItem(AUTOSAVE)).toBe(broken);
    };
    act(() => vi.advanceTimersByTime(2_000));
    expectRecoverySaveUntouched();
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expectRecoverySaveUntouched();
    act(() => result.current.saveGame());
    expectRecoverySaveUntouched();
    expect(logPush).not.toHaveBeenCalledWith("Game saved successfully!");
  });

  it("still creates a first autosave for a new game", () => {
    const { setShowRecovery } = renderSaveSystem();

    act(() => vi.advanceTimersByTime(1_000));

    expect(setShowRecovery).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(AUTOSAVE)!).player.level).toBe(1);
    expect(localStorage.getItem(BACKUP)).toBeNull();
  });

  it("still rotates a good autosave and preserves manual saving", () => {
    const original = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    localStorage.setItem(AUTOSAVE, original);
    const { result, logPush, setShowRecovery } = renderSaveSystem();

    act(() => vi.advanceTimersByTime(1_000));

    expect(setShowRecovery).not.toHaveBeenCalled();
    const current = localStorage.getItem(AUTOSAVE)!;
    expect(current).not.toBe(original);
    expect(JSON.parse(current).saveVersion).toBe(1);
    expect(localStorage.getItem(BACKUP)).toBe(original);
    expect(localStorage.getItem(SAVE)).toBe(current);

    act(() => result.current.saveGame());
    expect(logPush).toHaveBeenCalledWith("Game saved successfully!");
  });
});

describe("save import preflight", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  async function chooseImport(data: Record<string, unknown>) {
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
      const file = new File([JSON.stringify(data)], "hunter-save.json", { type: "application/json" });
      Object.defineProperty(this, "files", { value: [file] });
      this.dispatchEvent(new Event("change"));
    });
    const { result } = renderSaveSystem();
    act(() => result.current.importSave());
    expect(click).toHaveBeenCalledOnce();
  }

  it.each([
    ["unparseable nested JSON", "{"],
    ["missing nested player", JSON.stringify({ gold: 123 })],
    ["non-string nested autosave", { player: createInitialPlayer() }],
  ])("rejects %s before confirming or overwriting local progress", async (_reason, bad) => {
    const good = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    localStorage.setItem(AUTOSAVE, good);
    localStorage.setItem(SAVE, good);
    localStorage.setItem(BACKUP, good);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});

    await chooseImport({ [AUTOSAVE]: bad, [SAVE]: "invalid", [BACKUP]: "invalid" });

    await waitFor(() => expect(alert.mock.calls.length + confirm.mock.calls.length).toBe(1));
    expect(alert).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    expect(localStorage.getItem(AUTOSAVE)).toBe(good);
    expect(localStorage.getItem(SAVE)).toBe(good);
    expect(localStorage.getItem(BACKUP)).toBe(good);
  });

  it.each([SAVE, BACKUP])("rejects malformed %s even with a valid autosave", async (slot) => {
    const good = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const proposed = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    localStorage.setItem(AUTOSAVE, good);
    localStorage.setItem(slot, good);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});

    await chooseImport({ [AUTOSAVE]: proposed, [slot]: "null" });

    await waitFor(() => expect(alert.mock.calls.length + confirm.mock.calls.length).toBe(1));
    expect(alert).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    expect(localStorage.getItem(AUTOSAVE)).toBe(good);
    expect(localStorage.getItem(slot)).toBe(good);
  });

  it.each([{}, { saveVersion: 1 }])("still asks before loading valid export metadata %j", async (metadata) => {
    const good = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    localStorage.setItem(AUTOSAVE, good);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const proposed = JSON.stringify({ player: createInitialPlayer(), gold: 321, ...metadata });

    await chooseImport({ [AUTOSAVE]: proposed, [SAVE]: proposed, [BACKUP]: proposed, "hunters-path-setting": "enabled" });

    await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(alert).not.toHaveBeenCalled();
    expect(localStorage.getItem(AUTOSAVE)).toBe(good);
  });
});
