import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { makeGate } from "@/lib/game/gateSystem";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import { createInitialStats } from "@/lib/game/statsTracker";
import type { CombatResult, Gate, Player, RunningState } from "@/lib/game/types";
import { useCombatEngine } from "./useCombatEngine";
import { useItemUsage } from "./useItemUsage";
import type { Daily } from "@/lib/game/types";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function win(hp: number, vit: number, skipIntro = true, keyTest = false, refreshTest = false) {
  const quest = vi.fn();
  const achievement = vi.fn();
  const music = vi.fn();
  const gate = makeGate(0);
  gate.modifiers = [];
  gate.boss = { ...gate.boss, hp: 1, maxHp: 1, atk: 30, def: 0 };
  const noop = () => {};
  const { result } = renderHook(() => {
    const [player, setPlayer] = useState<Player>(() => {
      const initial = createInitialPlayer();
      return { ...initial, keys: 2, hp, maxHp: 100, stats: { ...initial.stats, VIT: vit } };
    });
    const [gates, setGates] = useState<Gate[]>([gate]);
    const [gold, setGold] = useState(refreshTest ? 50 : 0);
    const [running, setRunning] = useState<RunningState | null>(null);
    const [combatResult, setCombatResult] = useState<CombatResult | null>(null);
    const [stats, setGameStats] = useState(createInitialStats);
    const engine = useCombatEngine({
      player, setPlayer, gates, setGates, gold, setGold, pPower: 1000, prestigeUpgrades: {},
      running, setRunning, combatResult, setCombatResult, setGameStats,
      playSound: noop, playMusic: music, logPush: noop, triggerParticles: noop,
      triggerVisualEffect: noop, addDamageNumber: noop,
      hapticMedium: noop, hapticHeavy: noop, hapticSuccess: noop, hapticWarning: noop,
      hapticRumble: noop, handleLevelGain: noop, queueStoryEvent: noop,
      startSpiritBindingSequence: noop, clearSpiritBindingState: noop, updateStats: noop,
      rest: noop, trackQuestProgress: quest, runAchievementCheck: achievement,
    });
    const items = useItemUsage({
      player, setPlayer, playSound: noop, triggerVisualEffect: noop, triggerParticles: noop,
      addDamageNumber: noop, logPush: noop, inRun: engine.inRun, running,
      setCombatLog: engine.setCombatLog, daily: { active: false } as Daily,
      progressDaily: noop, startGate: engine.startGate,
    });
    return { ...engine, ...items, player, combatResult, stats, gold, gates };
  });
  if (refreshTest) {
    const refresh = result.current.refreshGates;
    const cost = result.current.refreshCost;
    expect(cost).toBeGreaterThan(0);
    const clicks = Math.floor(50 / cost) + 2;
    act(() => { for (let i = 0; i < clicks; i++) refresh(); });
    expect(result.current.gold).toBe(50 % cost);
    const remainingGates = result.current.gates;
    act(() => refresh());
    expect(result.current.gold).toBe(50 % cost);
    expect(result.current.gates).toBe(remainingGates);
    return { damage: 0, quest, achievement, music };
  }
  if (keyTest) {
    const staleKey = result.current.useKey;
    act(() => { staleKey(); staleKey(); });
    expect(result.current.player.keys).toBe(1);
    expect(result.current.bossIntro?.gate.name).toMatch(/^Instant Dungeon:/);
    expect(quest.mock.calls.filter(([event]) => event === "gate_entered")).toHaveLength(1);
    act(() => staleKey());
    expect(result.current.player.keys).toBe(1);
    act(() => result.current.skipBossIntro());
    act(() => vi.advanceTimersByTime(100));
    act(() => staleKey());
    expect(result.current.player.keys).toBe(1);
    return { damage: 0, quest, achievement, music };
  }
  act(() => result.current.startGate(gate));
  if (skipIntro) act(() => result.current.skipBossIntro());
  act(() => vi.advanceTimersByTime(2500));
  if (!skipIntro) act(() => vi.advanceTimersByTime(2500));
  expect(result.current.combatResult?.victory).toBe(true);
  return { damage: result.current.combatDamageTakenRef.current, quest, achievement, music };
}

it("does not award a no-damage clear when the boss lands a hit on the winning tick", () => {
  const { damage, quest, achievement } = win(100, 0);
  expect(damage).toBeGreaterThan(0);
  expect(quest).not.toHaveBeenCalledWith("gate_completed_no_damage");
  expect(achievement).toHaveBeenCalledWith(false);
});

it("counts a damage-free clear even when the hunter entered wounded", () => {
  const { damage, quest, achievement } = win(52, 1000);
  expect(damage).toBe(0);
  expect(quest).toHaveBeenCalledWith("gate_completed_no_damage");
  expect(achievement).toHaveBeenCalledWith(true);
});

it("does not restart combat when the original intro timeout fires after a skip", () => {
  const { music } = win(100, 1000);
  expect(music.mock.calls.filter(([track]) => track === "combat_music")).toHaveLength(1);
});

it("starts combat once when the boss intro finishes naturally", () => {
  const { music } = win(100, 1000, false);
  expect(music.mock.calls.filter(([track]) => track === "combat_music")).toHaveLength(1);
});

it("spends exactly one dungeon key for an accepted entry, including batched and stale clicks", () => { win(100, 1000, true, true); });

it("does not overspend gold on batched or stale gate refresh clicks", () => { win(100, 1000, true, false, true); });
