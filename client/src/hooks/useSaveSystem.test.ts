import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import { initialGameTime } from "@/lib/game/questSystem";
import { useSaveSystem } from "./useSaveSystem";

const AUTOSAVE = "hunters-path-autosave";
const SAVE = "hunters-path-save";
const CHECKPOINT = "hunters-path-checkpoint";
const BACKUP = "hunters-path-backup";
const IMPORT_GENERATION = "hunterpath-import-generation";

function renderSaveSystem(gold = 50) {
  const logPush = vi.fn();
  const setShowRecovery = vi.fn();
  const setGates = vi.fn();
  const setGold = vi.fn();
  const setDaily = vi.fn();
  const setGameTime = vi.fn();
  const state = {
    player: createInitialPlayer(),
    gates: [],
    gold,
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
        setGates,
        setGold,
        setDaily,
        setGameTime,
        setLog: vi.fn(),
        setOfflineGains: vi.fn(),
        setShowRecovery,
      },
      logPush,
    }),
  );
  return { ...hook, logPush, setShowRecovery, setGates, setGold, setDaily, setGameTime };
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
    ["zero XP threshold", JSON.stringify({ player: { ...createInitialPlayer(), expNext: 0 } })],
    ["non-growing XP threshold", JSON.stringify({ player: { ...createInitialPlayer(), expNext: 2 } })],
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

  it.each(["handleRecoveryFresh", "handleRecoveryBackup"] as const)(
    "preserves another tab’s import when %s comes from a stale recovery screen",
    (action) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const notify = vi.spyOn(window, "alert").mockImplementation(() => {});
      const overview = (gold: number) => JSON.stringify({ player: createInitialPlayer(), gold });
      localStorage.setItem(AUTOSAVE, "{");
      localStorage.setItem(BACKUP, overview(321));
      localStorage.setItem(IMPORT_GENERATION, "before-import");
      const { result, setShowRecovery } = renderSaveSystem();
      expect(setShowRecovery).toHaveBeenCalledWith(true);

      const imported = overview(456);
      const importedBackup = overview(777);
      localStorage.setItem(AUTOSAVE, imported);
      localStorage.setItem(BACKUP, importedBackup);
      localStorage.setItem(CHECKPOINT, imported);
      localStorage.setItem(IMPORT_GENERATION, "after-import");

      act(() => result.current[action]());
      expect(localStorage.getItem(AUTOSAVE)).toBe(imported);
      expect(localStorage.getItem(BACKUP)).toBe(importedBackup);
      expect(localStorage.getItem(CHECKPOINT)).toBe(imported);
      expect(localStorage.getItem(IMPORT_GENERATION)).toBe("after-import");
      expect(setShowRecovery).not.toHaveBeenCalledWith(false);
      expect(notify).toHaveBeenCalledWith(expect.stringMatching(/reload/i));
    },
  );

  it("prevents a healthy open tab from restoring progress discarded by Start Fresh", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const previous = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    for (const key of [AUTOSAVE, CHECKPOINT, BACKUP, SAVE]) localStorage.setItem(key, previous);
    localStorage.setItem(IMPORT_GENERATION, "shared-generation");
    localStorage.setItem("other-app", "keep");
    const sibling = renderSaveSystem(321);

    localStorage.setItem(AUTOSAVE, "{");
    const recovery = renderSaveSystem();
    expect(recovery.setShowRecovery).toHaveBeenCalledWith(true);
    act(() => recovery.result.current.handleRecoveryFresh());
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    act(() => sibling.result.current.saveGame());

    for (const key of [AUTOSAVE, CHECKPOINT, BACKUP, SAVE]) expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(IMPORT_GENERATION)).not.toBe("shared-generation");
    expect(localStorage.getItem("other-app")).toBe("keep");
    expect(sibling.logPush).toHaveBeenLastCalledWith(expect.stringMatching(/reload/i));
  });

  it("keeps the recovery screen and backup when Start Fresh cannot invalidate old tabs", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const notify = vi.spyOn(window, "alert").mockImplementation(() => {});
    const backup = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    localStorage.setItem(AUTOSAVE, "{");
    localStorage.setItem(BACKUP, backup);
    const { result, setShowRecovery } = renderSaveSystem();
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === IMPORT_GENERATION) throw new DOMException("Quota exceeded", "QuotaExceededError");
      setItem.call(this, key, value);
    });

    act(() => result.current.handleRecoveryFresh());
    expect(setShowRecovery).toHaveBeenCalledWith(true);
    expect(setShowRecovery).not.toHaveBeenCalledWith(false);
    expect(localStorage.getItem(AUTOSAVE)).toBe("{");
    expect(localStorage.getItem(BACKUP)).toBe(backup);
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/progress was kept/i));
  });

  it("does not autosave the outgoing game after restoring a backup", () => {
    const autosave = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const backup = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    localStorage.setItem(AUTOSAVE, autosave);
    localStorage.setItem(BACKUP, backup);
    const { result } = renderSaveSystem();

    act(() => result.current.handleRecoveryBackup());
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    act(() => vi.advanceTimersByTime(1_000));

    expect(localStorage.getItem(AUTOSAVE)).toBe(backup);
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
    expect(localStorage.getItem(SAVE)).toBeNull();

    act(() => result.current.saveGame());
    expect(localStorage.getItem(CHECKPOINT)).toBe(localStorage.getItem(AUTOSAVE));
    expect(localStorage.getItem(SAVE)).toBeNull();
    expect(logPush).toHaveBeenCalledWith("Game saved successfully!");
  });
});

describe("manual checkpoints", () => {
  beforeEach(() => localStorage.clear());

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("loads the autosave only when there is no manual checkpoint", () => {
    const current = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    localStorage.setItem(AUTOSAVE, current);
    const { result, logPush } = renderSaveSystem();

    act(() => result.current.loadGame());
    expect(logPush).toHaveBeenLastCalledWith("Game loaded successfully!");
    expect(localStorage.getItem(SAVE)).toBeNull();

    localStorage.setItem(CHECKPOINT, "");
    act(() => result.current.loadGame());
    expect(logPush).toHaveBeenLastCalledWith("Failed to load game. Save file may be corrupted.");
    expect(localStorage.getItem(CHECKPOINT)).toBe("");
    expect(localStorage.getItem(AUTOSAVE)).toBe(current);
  });

  it("prefers current autosave over the old mirrored slot and leaves its bytes intact", () => {
    const mirrored = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const latest = JSON.stringify({ player: createInitialPlayer(), gold: 456 });
    localStorage.setItem(SAVE, mirrored);
    localStorage.setItem(AUTOSAVE, mirrored);
    const { result, setGold } = renderSaveSystem();

    localStorage.setItem(AUTOSAVE, latest);
    act(() => result.current.loadGame());

    expect(setGold).toHaveBeenLastCalledWith(456);
    expect(localStorage.getItem(SAVE)).toBe(mirrored);
    expect(localStorage.getItem(AUTOSAVE)).toBe(latest);
  });

  it("starts from the legacy save when no autosave exists", () => {
    const legacy = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    localStorage.setItem(SAVE, legacy);
    const { setGold } = renderSaveSystem();
    expect(setGold).toHaveBeenLastCalledWith(123);
    expect(localStorage.getItem(SAVE)).toBe(legacy);
  });

  it("manually loads older checkpoints without overwriting state with missing fields", () => {
    localStorage.setItem(SAVE, JSON.stringify({ player: createInitialPlayer(), gold: 0 }));
    const { result, logPush, setGates, setGold, setDaily, setGameTime } = renderSaveSystem();

    act(() => result.current.loadGame());

    expect(setGates).toHaveBeenLastCalledWith(expect.any(Array));
    expect(setGold).toHaveBeenLastCalledWith(0);
    expect(setDaily).toHaveBeenLastCalledWith(expect.objectContaining({ availableQuests: expect.any(Array) }));
    expect(setGameTime).toHaveBeenLastCalledWith(initialGameTime());
    expect(logPush).toHaveBeenLastCalledWith("Game loaded successfully!");
  });

  it("keeps a deliberate checkpoint when another mounted game writes a newer autosave", () => {
    const first = renderSaveSystem(123);
    const second = renderSaveSystem(456);

    act(() => first.result.current.saveGame());
    const checkpoint = localStorage.getItem(CHECKPOINT);
    expect(JSON.parse(checkpoint!).gold).toBe(123);
    act(() => second.result.current.silentSave());
    expect(JSON.parse(localStorage.getItem(AUTOSAVE)!).gold).toBe(456);
    expect(localStorage.getItem(CHECKPOINT)).toBe(checkpoint);
    act(() => second.result.current.loadGame());
    expect(second.setGold).toHaveBeenLastCalledWith(123);
  });

  it("leaves the existing checkpoint intact if storage rejects the manual write", () => {
    const manual = JSON.stringify({ player: createInitialPlayer(), gold: 234 });
    localStorage.setItem(CHECKPOINT, manual);
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === CHECKPOINT) throw new DOMException("Quota exceeded", "QuotaExceededError");
      setItem.call(this, key, value);
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result, logPush } = renderSaveSystem();

    act(() => result.current.saveGame());

    expect(localStorage.getItem(CHECKPOINT)).toBe(manual);
    expect(localStorage.getItem(AUTOSAVE)).not.toBeNull();
    expect(logPush).toHaveBeenLastCalledWith("Could not save a manual checkpoint. Your previous checkpoint was kept.");
  });

  it.each(["resetGame", "deleteAllSaveData"] as const)(
    "leaves a newer import untouched when a stale tab calls %s",
    (action) => {
      const notify = vi.spyOn(window, "alert").mockImplementation(() => {});
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      const { result, setGold } = renderSaveSystem();
      const imported = JSON.stringify({ player: createInitialPlayer(), gold: 456 });
      const keys = [SAVE, AUTOSAVE, BACKUP, CHECKPOINT];
      keys.forEach(key => localStorage.setItem(key, imported));
      localStorage.setItem(IMPORT_GENERATION, "after-import");
      setGold.mockClear();

      act(() => result.current[action]());
      for (const key of keys) expect(localStorage.getItem(key)).toBe(imported);
      expect(localStorage.getItem(IMPORT_GENERATION)).toBe("after-import");
      expect(setGold).not.toHaveBeenCalled();
      expect(confirm).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledWith(expect.stringMatching(/reload/i));
    },
  );

  it("rechecks the import marker after Reset confirmation", () => {
    const imported = JSON.stringify({ player: createInitialPlayer(), gold: 456 });
    const notify = vi.spyOn(window, "alert").mockImplementation(() => {});
    vi.spyOn(window, "confirm").mockImplementation(() => {
      localStorage.setItem(AUTOSAVE, imported);
      localStorage.setItem(IMPORT_GENERATION, "import-during-confirmation");
      return true;
    });
    const { result, setGold } = renderSaveSystem();
    setGold.mockClear();

    act(() => result.current.resetGame());
    expect(localStorage.getItem(AUTOSAVE)).toBe(imported);
    expect(setGold).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/reload/i));
  });

  it("does not recreate deleted progress on page hide or a pending autosave", () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      const previous = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
      for (const key of [AUTOSAVE, BACKUP, CHECKPOINT, SAVE]) localStorage.setItem(key, previous);
      localStorage.setItem("other-app", "keep");
      const { result } = renderSaveSystem(321);

      // jsdom does not navigate, so this hook represents the departing page.
      act(() => result.current.deleteAllSaveData());
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      act(() => vi.advanceTimersByTime(2_000));

      for (const key of [AUTOSAVE, BACKUP, CHECKPOINT, SAVE]) {
        expect(localStorage.getItem(key)).toBeNull();
      }
      expect(localStorage.getItem("other-app")).toBe("keep");
    } finally {
      vi.useRealTimers();
    }
  });

  it("prevents another already-open tab from restoring deleted progress", () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      const previous = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
      for (const key of [AUTOSAVE, CHECKPOINT, BACKUP, SAVE]) localStorage.setItem(key, previous);
      localStorage.setItem(IMPORT_GENERATION, "shared-generation");
      const deleting = renderSaveSystem(321);
      const sibling = renderSaveSystem(321);

      act(() => deleting.result.current.deleteAllSaveData());
      expect(localStorage.getItem(IMPORT_GENERATION)).not.toBe("shared-generation");
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      act(() => vi.advanceTimersByTime(2_000));
      act(() => sibling.result.current.saveGame());

      for (const key of [AUTOSAVE, CHECKPOINT, BACKUP, SAVE]) expect(localStorage.getItem(key)).toBeNull();
      expect(sibling.logPush).toHaveBeenLastCalledWith(expect.stringMatching(/reload/i));

      const fresh = renderSaveSystem(50);
      act(() => fresh.result.current.silentSave());
      expect(JSON.parse(localStorage.getItem(AUTOSAVE)!).gold).toBe(50);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps all slots and allows saving if deletion cannot invalidate stale tabs", () => {
    const previous = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    for (const key of [AUTOSAVE, CHECKPOINT, BACKUP, SAVE]) localStorage.setItem(key, previous);
    const notify = vi.spyOn(window, "alert").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function(this: Storage, key, value) {
      if (key === IMPORT_GENERATION) throw new DOMException("Quota exceeded", "QuotaExceededError");
      setItem.call(this, key, value);
    });
    const { result } = renderSaveSystem(321);
    act(() => result.current.deleteAllSaveData());

    for (const key of [AUTOSAVE, CHECKPOINT, BACKUP, SAVE]) {
      expect(localStorage.getItem(key)).toBe(previous);
    }
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/progress was kept/i));
    expect(result.current.silentSave()).toBeTruthy();
  });

  it("clears all active save slots only after reset is confirmed", () => {
    const previous = JSON.stringify({ player: createInitialPlayer(), gold: 140 });
    localStorage.setItem(SAVE, previous);
    localStorage.setItem(CHECKPOINT, previous);
    localStorage.setItem(AUTOSAVE, previous);
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const { result } = renderSaveSystem();

    act(() => result.current.resetGame());
    expect(localStorage.getItem(SAVE)).toBe(previous);
    expect(localStorage.getItem(CHECKPOINT)).toBe(previous);
    expect(localStorage.getItem(AUTOSAVE)).toBe(previous);
    act(() => result.current.resetGame());
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(SAVE)).toBeNull();
    expect(localStorage.getItem(CHECKPOINT)).toBeNull();
    expect(localStorage.getItem(AUTOSAVE)).toBeNull();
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

  it.each([0, -1, 2, null, "100"])("rejects unsafe XP threshold %s before replacing a usable save", async (expNext) => {
    const good = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const bad = JSON.stringify({ player: { ...createInitialPlayer(), expNext }, gold: 321 });
    localStorage.setItem(AUTOSAVE, good);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    await chooseImport({ [AUTOSAVE]: bad });
    await waitFor(() => expect(alert.mock.calls.length + confirm.mock.calls.length).toBe(1));
    expect(alert).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    expect(localStorage.getItem(AUTOSAVE)).toBe(good);
  });

  it.each([SAVE, BACKUP, CHECKPOINT])("rejects malformed %s even with a valid autosave", async (slot) => {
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

  it.each([false, true])("imports a legacy save without inventing a checkpoint (mirror=%s)", async (mirror) => {
    const older = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const imported = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    localStorage.setItem(CHECKPOINT, older);
    localStorage.setItem(SAVE, older);
    localStorage.setItem(BACKUP, older);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");

    await chooseImport({ [AUTOSAVE]: imported, ...(mirror ? { [SAVE]: older } : {}) });

    await waitFor(() => expect(localStorage.getItem(AUTOSAVE)).toBe(imported));
    expect(localStorage.getItem(SAVE)).toBe(mirror ? older : null);
    expect(localStorage.getItem(BACKUP)).toBeNull();
    expect(localStorage.getItem(CHECKPOINT)).toBeNull();
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(localStorage.getItem(AUTOSAVE)).toBe(imported);
  });

  it("preserves the two distinct slots in an explicit checkpoint export", async () => {
    const checkpoint = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const autosave = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await chooseImport({ [AUTOSAVE]: autosave, [CHECKPOINT]: checkpoint });
    await waitFor(() => expect(localStorage.getItem(CHECKPOINT)).toBe(checkpoint));
    expect(localStorage.getItem(AUTOSAVE)).toBe(autosave);
  });

  it("protects imported game slots from a tab that was already open", async () => {
    const older = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const imported = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    const checkpoint = JSON.stringify({ player: createInitialPlayer(), gold: 456 });
    localStorage.setItem(AUTOSAVE, older);
    const stale = renderSaveSystem(123);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");

    await chooseImport({
      [AUTOSAVE]: imported, [CHECKPOINT]: checkpoint, [BACKUP]: older,
      [IMPORT_GENERATION]: "external-marker",
    });

    await waitFor(() => expect(localStorage.getItem(AUTOSAVE)).toBe(imported));
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    act(() => stale.result.current.saveGame());
    expect(localStorage.getItem(AUTOSAVE)).toBe(imported);
    expect(localStorage.getItem(CHECKPOINT)).toBe(checkpoint);
    expect(localStorage.getItem(BACKUP)).toBe(older);
    expect(localStorage.getItem(IMPORT_GENERATION)).toMatch(/^\d+(?:-\d+){3}$/);
    expect(stale.logPush).toHaveBeenCalledWith(expect.stringContaining("reload this tab"));
    expect(stale.logPush).not.toHaveBeenCalledWith("Game saved successfully!");

    const reloaded = renderSaveSystem(321);
    expect(reloaded.setGold).toHaveBeenCalledWith(321);
    act(() => reloaded.result.current.saveGame());
    expect(reloaded.logPush).toHaveBeenCalledWith("Game saved successfully!");
    expect(JSON.parse(localStorage.getItem(CHECKPOINT)!).gold).toBe(321);
  });

  it("rolls back imported slots if storage rejects the new import generation", async () => {
    const older = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const imported = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    localStorage.setItem(AUTOSAVE, older);
    localStorage.setItem(CHECKPOINT, older);
    const stale = renderSaveSystem(123);
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === IMPORT_GENERATION) throw new DOMException("Quota exceeded", "QuotaExceededError");
      setItem.call(this, key, value);
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});

    await chooseImport({ [AUTOSAVE]: imported });

    await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining("Previous save restored")));
    expect(localStorage.getItem(AUTOSAVE)).toBe(older);
    expect(localStorage.getItem(CHECKPOINT)).toBe(older);
    expect(localStorage.getItem(IMPORT_GENERATION)).toBeNull();
    act(() => stale.result.current.saveGame());
    expect(stale.logPush).toHaveBeenCalledWith("Game saved successfully!");
  });

  it("restores earlier writes if clearing the old explicit checkpoint fails", async () => {
    const older = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const imported = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    localStorage.setItem(AUTOSAVE, older);
    localStorage.setItem(CHECKPOINT, older);
    localStorage.setItem(SAVE, older);
    localStorage.setItem(BACKUP, older);
    const removeItem = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, key) {
      if (key === CHECKPOINT) throw new DOMException("Denied", "SecurityError");
      removeItem.call(this, key);
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});

    await chooseImport({ [AUTOSAVE]: imported });

    await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining("Previous save restored")));
    expect(localStorage.getItem(AUTOSAVE)).toBe(older);
    expect(localStorage.getItem(CHECKPOINT)).toBe(older);
    expect(localStorage.getItem(SAVE)).toBe(older);
    expect(localStorage.getItem(BACKUP)).toBe(older);
  });

  it("rolls back earlier import writes after a later quota failure", async () => {
    const older = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const imported = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    const setting = "hunters-path-import-quota-fixture";
    localStorage.setItem(AUTOSAVE, older);
    localStorage.setItem(SAVE, older);
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === SAVE && value === imported) throw new DOMException("Quota exceeded", "QuotaExceededError");
      setItem.call(this, key, value);
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});

    await chooseImport({ [AUTOSAVE]: imported, [setting]: "new", [SAVE]: imported });

    await waitFor(() => expect(alert).toHaveBeenCalledOnce());
    expect(localStorage.getItem(AUTOSAVE)).toBe(older);
    expect(localStorage.getItem(SAVE)).toBe(older);
    expect(localStorage.getItem(setting)).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining("Previous save restored"));
  });

  it("preserves an observed concurrent autosave when a later import write fails", async () => {
    const older = JSON.stringify({ player: createInitialPlayer(), gold: 123 });
    const imported = JSON.stringify({ player: createInitialPlayer(), gold: 321 });
    const concurrent = JSON.stringify({ player: createInitialPlayer(), gold: 456 });
    const setting = "hunters-path-import-concurrent-fixture";
    localStorage.setItem(AUTOSAVE, older);
    localStorage.setItem(SAVE, older);
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === SAVE && value === imported) {
        setItem.call(this, AUTOSAVE, concurrent);
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});

    await chooseImport({ [AUTOSAVE]: imported, [setting]: "new", [SAVE]: imported });

    await waitFor(() => expect(alert).toHaveBeenCalledOnce());
    expect(localStorage.getItem(AUTOSAVE)).toBe(concurrent);
    expect(localStorage.getItem(SAVE)).toBe(older);
    expect(localStorage.getItem(setting)).toBeNull();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining("or fully restore"));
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

it.each([true, false])("keeps a same-day forfeited quest set when restoring a manual checkpoint (penalty armed=%s)", (penaltyArmed) => {
  localStorage.clear();
  const daily = {
    active: false, completed: false, penaltyArmed, questReputation: 42,
    lastResetDate: new Date().toDateString(), availableQuests: [], completedQuests: [],
  };
  localStorage.setItem(CHECKPOINT, JSON.stringify({ player: createInitialPlayer(), daily }));
  const { result, setDaily } = renderSaveSystem();
  act(() => result.current.loadGame());
  expect(setDaily).toHaveBeenLastCalledWith(daily);
  localStorage.clear();
});
