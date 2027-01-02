import { useCallback, useEffect, useRef } from "react";
import type { Player, Gate, Daily, GameTime } from "@/lib/game/types";
import { generateDailyQuests, initialGameTime } from "@/lib/game/questSystem";
import { generateGatePool } from "@/lib/game/gateSystem";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import { SPIRIT_TYPES, SPIRIT_ABILITIES, SPIRIT_DESCRIPTIONS } from "@/lib/game/spiritSystem";

// Save format version — bump when the shape of saved data changes
const SAVE_VERSION = 1;

/** Safely read and parse a JSON value from localStorage. Returns `null` on any failure. */
export function safeParse<T = unknown>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn(`[save-recovery] Failed to parse "${key}":`, err);
    return null;
  }
}

const AUTOSAVE_KEY = "hunters-path-autosave";
const LEGACY_SAVE_KEY = "hunters-path-save";
const BACKUP_KEY = "hunters-path-backup";
// Older builds wrote the legacy key on every autosave. Only this new key
// documents that the player deliberately made a checkpoint.
const CHECKPOINT_KEY = "hunters-path-checkpoint";
// Internal, deliberately outside the portable "hunters-path-" namespace.
const IMPORT_GENERATION_KEY = "hunterpath-import-generation";
const GAME_SAVE_KEYS = [AUTOSAVE_KEY, LEGACY_SAVE_KEY, BACKUP_KEY, CHECKPOINT_KEY];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasImportablePlayer(raw: string): boolean {
  try {
    const save: unknown = JSON.parse(raw);
    if (!isRecord(save) || !isRecord(save.player)) return false;
    const { exp, expNext } = save.player;
    // Progression repeatedly subtracts expNext and multiplies/floors it.
    // Zero/negative or non-growing thresholds can freeze the game, including
    // during offline XP calculation before the recovery screen can render.
    return typeof exp === "number" && Number.isSafeInteger(exp) && exp >= 0 &&
      typeof expNext === "number" && Number.isSafeInteger(expNext) && expNext >= 3;
  } catch {
    return false;
  }
}

const rand = (min: number, max: number) =>
  Math.floor(Math.random() * (max - min + 1)) + min;

// Thematic gate names by rank (needed for migration during load)
const GATE_NAMES: Record<string, string[]> = {
  E: [
    "Goblin Burrow", "Mushroom Grotto", "Rat Warren", "Slime Pit",
    "Mossy Tunnel", "Abandoned Mine", "Shallow Cave", "Dusty Cellar",
  ],
  D: [
    "Orc Stronghold", "Cursed Mines", "Swamp Depths", "Iron Crypt",
    "Bandit Hideout", "Troll Bridge", "Dark Hollow", "Bone Quarry",
  ],
  C: [
    "Shadow Forest", "Moonlit Ruins", "Phantom Keep", "Crimson Marsh",
    "Spider Nest", "Haunted Chapel", "Witch's Glade", "Twilight Gorge",
  ],
  B: [
    "Troll Citadel", "Thunder Peak", "Frozen Fortress", "Magma Cavern",
    "War Bastion", "Storm Spire", "Obsidian Vault", "Siege Grounds",
  ],
  A: [
    "Dragon's Lair", "Inferno Sanctum", "Sky Fortress", "Ashen Throne",
    "Blazing Halls", "Wyrm's Den", "Phoenix Roost", "Flame Citadel",
  ],
  S: [
    "Void Nexus", "Abyssal Gate", "Reality Fracture", "Chaos Rift",
    "World's Edge", "Dimensional Tear", "Oblivion Core", "Shattered Plane",
  ],
};

/** Migrate old-format spirits during save load */
function migrateSpirits(spirits: any[]): any[] {
  return (spirits || [])
    .map((spirit: any) => {
      if (spirit.rarity && spirit.abilities && spirit.type) {
        return spirit;
      }
      const type = SPIRIT_TYPES[rand(0, SPIRIT_TYPES.length - 1)];
      const rarity = "common";
      const availableAbilities = SPIRIT_ABILITIES[type];
      const abilities = availableAbilities.slice(0, 1);
      return {
        id: spirit.id,
        name: spirit.name,
        power: spirit.power,
        rarity,
        abilities,
        level: 1,
        exp: 0,
        expToNext: 100,
        type,
        description: SPIRIT_DESCRIPTIONS[type],
      };
    })
    .filter(
      (s: any) => !s.id?.startsWith("debug_") && !s.name?.startsWith("Debug ")
    );
}

/** Fix maxHp/maxMp if they're lower than expected for the player's level */
function fixPlayerStats(player: any): void {
  const expectedMaxHp = 100 + ((player.level || 1) - 1) * 10;
  const expectedMaxMp = 50 + ((player.level || 1) - 1) * 5;
  if ((player.maxHp || 0) < expectedMaxHp) {
    player.maxHp = expectedMaxHp;
    player.hp = Math.min(player.hp ?? expectedMaxHp, expectedMaxHp);
  }
  if ((player.maxMp || 0) < expectedMaxMp) {
    player.maxMp = expectedMaxMp;
    player.mp = Math.min(player.mp ?? expectedMaxMp, expectedMaxMp);
  }
}

/** Migrate old gate names to thematic names */
function migrateGateNames(gates: any[]): void {
  for (const g of gates) {
    if (/^[A-Z]-Rank Gate/.test(g.name)) {
      const pool = GATE_NAMES[g.rank] ?? GATE_NAMES["E"];
      g.name = pool[Math.floor(Math.random() * pool.length)];
    }
  }
}

interface SaveSystemSetters {
  setPlayer: React.Dispatch<React.SetStateAction<Player>>;
  setGates: React.Dispatch<React.SetStateAction<Gate[]>>;
  setGold: React.Dispatch<React.SetStateAction<number>>;
  setDaily: React.Dispatch<React.SetStateAction<Daily>>;
  setGameTime: React.Dispatch<React.SetStateAction<GameTime>>;
  setLog: React.Dispatch<React.SetStateAction<string[]>>;
  setShowRecovery: React.Dispatch<React.SetStateAction<boolean>>;
  setOfflineGains: React.Dispatch<React.SetStateAction<{
    show: boolean;
    exp: number;
    gold: number;
    hours: number;
  } | null>>;
}

interface SaveSystemState {
  player: Player;
  gates: Gate[];
  gold: number;
  daily: Daily;
  gameTime: GameTime;
}

interface UseSaveSystemOptions {
  state: SaveSystemState;
  setters: SaveSystemSetters;
  logPush: (msg: string) => void;
}

/**
 * useSaveSystem — manages autosave, visibility-change save, and all
 * save/load/export/import/reset/recovery functions.
 */
export function useSaveSystem({ state, setters, logPush }: UseSaveSystemOptions) {
  const { player, gates, gold, daily, gameTime } = state;
  const { setPlayer, setGates, setGold, setDaily, setGameTime, setLog, setShowRecovery, setOfflineGains } = setters;

  // Keep refs to current state for the visibility-change handler
  const stateRef = useRef(state);
  const canPersist = useRef(false);
  const generationAtLoad = useRef<string | null>(null);
  const staleImportNotified = useRef(false);
  const logPushRef = useRef(logPush);
  stateRef.current = state;
  logPushRef.current = logPush;

  const canWriteGame = useCallback((manual = false) => {
    if (!canPersist.current) return false;
    try {
      // Check synchronously: the storage event can be delayed in a background tab.
      if (localStorage.getItem(IMPORT_GENERATION_KEY) === generationAtLoad.current) return true;
      if (manual || !staleImportNotified.current) {
        staleImportNotified.current = true;
        logPushRef.current("Save data changed in another tab. To continue saving, reload this tab.");
      }
    } catch (error) {
      console.warn("[save-recovery] Failed to read save generation:", error);
      if (manual) logPushRef.current("Could not verify browser storage. Your previous checkpoint was kept.");
    }
    return false;
  }, []);

  const silentSave = useCallback(() => {
    // Never rotate an unreadable autosave over the good backup while recovery is open.
    if (!canWriteGame()) return false;

    const gameState = {
      player: stateRef.current.player,
      gates: stateRef.current.gates,
      gold: stateRef.current.gold,
      gameTime: stateRef.current.gameTime,
      daily: stateRef.current.daily,
      lastSaved: new Date().toISOString(),
      saveVersion: SAVE_VERSION,
    };
    // Rotating backup: copy current autosave -> backup before overwriting
    try {
      const prev = localStorage.getItem(AUTOSAVE_KEY);
      if (prev) {
        localStorage.setItem(BACKUP_KEY, prev);
      }
    } catch (e) {
      console.warn("[save-recovery] Failed to write backup:", e);
    }
    try {
      const serialized = JSON.stringify(gameState);
      localStorage.setItem(AUTOSAVE_KEY, serialized);
      return serialized;
    } catch (error) {
      console.warn("[save-recovery] Failed to write autosave:", error);
      return false;
    }
  }, [canWriteGame]);

  const saveGame = useCallback(() => {
    if (!canWriteGame(true)) return;
    const serialized = silentSave();
    if (serialized) {
      try {
        localStorage.setItem(CHECKPOINT_KEY, serialized);
        logPush("Game saved successfully!");
        return;
      } catch (error) {
        console.warn("[save-recovery] Failed to write manual save:", error);
      }
    }
    logPush("Could not save a manual checkpoint. Your previous checkpoint was kept.");
  }, [canWriteGame, silentSave, logPush]);

  const exportSave = useCallback(() => {
    const data: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("hunters-path-")) {
        data[key] = localStorage.getItem(key)!;
      }
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const date = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `hunters-path-save-${date}.json`;
    a.click();
    URL.revokeObjectURL(url);
    logPush("Save exported!");
  }, [logPush]);

  const importSave = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data: unknown = JSON.parse(ev.target?.result as string);
          if (!isRecord(data) || !data[AUTOSAVE_KEY]) {
            alert("Invalid save file: missing autosave data.");
            return;
          }
          // Exports store raw localStorage strings. Check every entry that
          // would be written before showing confirmation or replacing a slot.
          const entries: [string, string | null][] = [];
          for (const [key, value] of Object.entries(data)) {
            if (!key.startsWith("hunters-path-")) continue;
            if (
              typeof value !== "string" ||
              (GAME_SAVE_KEYS.includes(key) && !hasImportablePlayer(value))
            ) {
              alert("Invalid save file: damaged save data.");
              return;
            }
            entries.push([key, value]);
          }
          if (
            !window.confirm(
              "This will overwrite your current save. Reload any other open game tabs after importing. Continue?"
            )
          )
            return;
          // Game slots are replaced as a set. A legacy export cannot identify
          // an explicit checkpoint, and omitted slots from another game must
          // not be available to Load or Recovery after a successful import.
          for (const key of GAME_SAVE_KEYS) {
            if (!entries.some(([entryKey]) => entryKey === key)) entries.push([key, null]);
          }
          // Include the notification marker in the same best-effort rollback.
          // Write it last so old tabs see it after the new slots are installed.
          const generation = crypto.getRandomValues(new Uint32Array(4)).join("-");
          entries.push([IMPORT_GENERATION_KEY, generation]);
          const previous = new Map(entries.map(([key]) => [key, localStorage.getItem(key)]));
          const applied: [string, string | null][] = [];
          try {
            for (const [key, value] of entries) {
              if (value === null) localStorage.removeItem(key);
              else localStorage.setItem(key, value);
              applied.push([key, value]);
            }
          } catch {
            let restored = true;
            for (const [key, value] of applied.reverse()) {
              try {
                // Do not deliberately overwrite a different value from another tab.
                if (localStorage.getItem(key) !== value) {
                  restored = false;
                  continue;
                }
                const original = previous.get(key) ?? null;
                if (original === null) localStorage.removeItem(key);
                else localStorage.setItem(key, original);
              } catch {
                restored = false;
              }
            }
            alert(restored
              ? "Could not import save: browser storage rejected a write. Previous save restored."
              : "Could not import save or fully restore earlier data. Keep your save file and close other game tabs before retrying.");
            return;
          }
          // Do not let this tab autosave the outgoing game on reload.
          canPersist.current = false;
          window.location.reload();
        } catch {
          alert("Failed to read save file. Is it valid JSON?");
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }, []);

  const loadGame = useCallback(() => {
    try {
      const saved = localStorage.getItem(CHECKPOINT_KEY) ??
        localStorage.getItem(AUTOSAVE_KEY) ?? localStorage.getItem(LEGACY_SAVE_KEY);
      if (saved === null) {
        logPush("No save file found.");
        return;
      }

      const gameState = JSON.parse(saved);
      if (!hasImportablePlayer(saved)) throw new Error("Missing player");

      // Ensure equipment property exists for old save data
      if (!gameState.player.equipment) {
        gameState.player.equipment = {};
      }

      // Handle old daily quest structure
      if (gameState.daily) {
        if (!gameState.daily.questReputation) {
          gameState.daily.questReputation = 0;
        }
        // A forfeited daily set intentionally has empty lists. Do not revive
        // it on manual load; the normal calendar reset will refresh it.
        const forfeited = gameState.daily.active === false &&
          gameState.daily.completed === false &&
          Array.isArray(gameState.daily.availableQuests) &&
          gameState.daily.availableQuests.length === 0 &&
          Array.isArray(gameState.daily.completedQuests) &&
          gameState.daily.completedQuests.length === 0 &&
          typeof gameState.daily.penaltyArmed === "boolean" &&
          typeof gameState.daily.lastResetDate === "string";
        if (!forfeited && (
          !gameState.daily.availableQuests ||
          gameState.daily.availableQuests.length === 0
        )) {
          gameState.daily.availableQuests = generateDailyQuests(
            gameState.player.level,
            gameState.daily.questReputation
          );
          gameState.daily.active = true;
        }
      }

      // Migrate spirits
      gameState.player.spirits = migrateSpirits(gameState.player.spirits);

      fixPlayerStats(gameState.player);
      const level = gameState.player.level || 1;
      const gates = gameState.gates ?? generateGatePool(level);
      migrateGateNames(gates);
      const daily = gameState.daily ?? {
        active: true,
        availableQuests: generateDailyQuests(level, 0),
        completedQuests: [],
        completed: false,
        penaltyArmed: false,
        questReputation: 0,
      };

      setPlayer(gameState.player);
      setGates(gates);
      setGold(gameState.gold ?? 50);
      setGameTime(gameState.gameTime ?? initialGameTime());
      setDaily(daily);
      logPush("Game loaded successfully!");
    } catch {
      logPush("Failed to load game. Save file may be corrupted.");
    }
  }, [logPush, setPlayer, setGates, setGold, setGameTime, setDaily]);

  const isCurrentSaveGeneration = useCallback(() => {
    // Unlike autosaving, these actions can run while persistence is disabled
    // (for example, on the recovery screen). Check just the generation marker.
    try {
      if (localStorage.getItem(IMPORT_GENERATION_KEY) === generationAtLoad.current) return true;
      alert("Save data changed in another tab. Reload this tab before changing your saved progress.");
    } catch (error) {
      console.warn("[save-recovery] Failed to read save generation:", error);
      alert("Could not verify browser storage. Reload before changing your saved progress.");
    }
    return false;
  }, []);

  const clearSaveData = useCallback(() => {
    if (!isCurrentSaveGeneration()) return false;
    // Invalidate already-open tabs before removing slots. The existing marker
    // lives outside the save prefix, so it survives deletion but isn't exported.
    try {
      const generation = crypto.getRandomValues(new Uint32Array(4)).join("-");
      localStorage.setItem(IMPORT_GENERATION_KEY, generation);
    } catch (error) {
      console.warn("[save-recovery] Failed to change save generation:", error);
      alert("Could not delete save data safely. Your saved progress was kept.");
      return false;
    }
    // Reload can hide this document, which would otherwise save the old game again.
    canPersist.current = false;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("hunters-path-")) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
    return true;
  }, [isCurrentSaveGeneration]);

  const handleRecoveryFresh = useCallback(() => {
    if (!clearSaveData()) return;
    setShowRecovery(false);
    window.location.reload();
  }, [clearSaveData, setShowRecovery]);

  const handleRecoveryBackup = useCallback(() => {
    if (!isCurrentSaveGeneration()) return;
    const raw = localStorage.getItem(BACKUP_KEY);
    if (raw === null || !hasImportablePlayer(raw)) {
      alert("Backup is also corrupt. Please start fresh.");
      return;
    }
    localStorage.setItem(AUTOSAVE_KEY, raw);
    canPersist.current = false;
    setShowRecovery(false);
    window.location.reload();
  }, [isCurrentSaveGeneration, setShowRecovery]);

  const resetGame = useCallback(() => {
    if (!isCurrentSaveGeneration()) return;
    if (
      confirm(
        "Are you sure you want to reset your progress? This cannot be undone."
      )
    ) {
      // An import in another tab can finish during the confirmation.
      if (!isCurrentSaveGeneration()) return;
      setPlayer(createInitialPlayer());
      setGates(generateGatePool(1));
      setGold(50);
      setGameTime(initialGameTime());

      const newQuests = generateDailyQuests(1, 0);
      setDaily({
        active: true,
        availableQuests: newQuests,
        completedQuests: [],
        completed: false,
        penaltyArmed: false,
        questReputation: 0,
      });

      setLog(["Game reset. Welcome back, Hunter!"]);
      localStorage.removeItem(CHECKPOINT_KEY);
      localStorage.removeItem(LEGACY_SAVE_KEY);
      localStorage.removeItem(AUTOSAVE_KEY);
    }
  }, [isCurrentSaveGeneration, setPlayer, setGates, setGold, setGameTime, setDaily, setLog]);

  const deleteAllSaveData = useCallback(() => {
    if (clearSaveData()) window.location.reload();
  }, [clearSaveData]);

  // Load game on startup
  useEffect(() => {
    canPersist.current = false;
    generationAtLoad.current = localStorage.getItem(IMPORT_GENERATION_KEY);
    const raw = localStorage.getItem(AUTOSAVE_KEY) ?? localStorage.getItem(LEGACY_SAVE_KEY);
    if (raw !== null) {
      let gameState: any;
      try {
        gameState = JSON.parse(raw);
      } catch (err) {
        console.error("[save-recovery] Corrupt autosave detected:", err);
        setShowRecovery(true);
        return;
      }
      if (!hasImportablePlayer(raw)) {
        console.error("[save-recovery] Autosave missing or invalid player progression");
        setShowRecovery(true);
        return;
      }
      try {
        // Migrate spirits
        gameState.player.spirits = migrateSpirits(gameState.player.spirits);

        // Fix maxHp/maxMp
        fixPlayerStats(gameState.player);

        setPlayer(gameState.player);

        // Migrate old gate names
        const loadedGates = gameState.gates || generateGatePool(gameState.player?.level || 1);
        migrateGateNames(loadedGates);
        setGates(loadedGates);

        setGold(gameState.gold ?? 50);
        setGameTime(gameState.gameTime || initialGameTime());
        setDaily(
          gameState.daily || {
            active: true,
            availableQuests: generateDailyQuests(
              gameState.player?.level || 1,
              0
            ),
            completedQuests: [],
            completed: false,
            penaltyArmed: false,
            questReputation: 0,
          }
        );

        // Calculate offline progress
        if (gameState.lastSaved) {
          const msElapsed = Date.now() - new Date(gameState.lastSaved).getTime();
          const hoursElapsed = Math.min(8, msElapsed / (1000 * 60 * 60));

          if (hoursElapsed >= 0.1) {
            const level = gameState.player?.level || 1;
            const offlineExpPerHour = 20 + level * 5;
            const offlineGoldPerHour = 10 + level * 3;
            const offlineExp = Math.floor(offlineExpPerHour * hoursElapsed);
            const offlineGold = Math.floor(offlineGoldPerHour * hoursElapsed);

            setGold(g => g + offlineGold);

            setPlayer(p => {
              let exp = p.exp + offlineExp;
              let level = p.level;
              let expNext = p.expNext;
              let points = p.points;
              let maxHp = p.maxHp;
              let maxMp = p.maxMp;

              while (exp >= expNext) {
                exp -= expNext;
                level += 1;
                expNext = Math.floor(expNext * 1.35);
                points += 5;
                maxHp += 10;
                maxMp += 5;
              }

              return { ...p, exp, level, expNext, points, maxHp, maxMp };
            });

            setOfflineGains({
              show: true,
              exp: offlineExp,
              gold: offlineGold,
              hours: hoursElapsed,
            });
          }
        }

        setLog(["Game loaded from auto-save. Welcome back, Hunter!"]);
      } catch (error) {
        console.error("[save-recovery] Failed to apply auto-save:", error);
        setShowRecovery(true);
        return;
      }
    }
    canPersist.current = true;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced auto-save: persists within 1s of any state change.
  useEffect(() => {
    const timer = setTimeout(silentSave, 1000);
    return () => clearTimeout(timer);
  }, [player, gates, gold, daily, gameTime, silentSave]);

  // Save immediately when user switches away or closes the PWA
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") silentSave();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [silentSave]);

  return {
    saveGame,
    exportSave,
    importSave,
    loadGame,
    resetGame,
    deleteAllSaveData,
    handleRecoveryFresh,
    handleRecoveryBackup,
    silentSave,
    safeParse,
  };
}
