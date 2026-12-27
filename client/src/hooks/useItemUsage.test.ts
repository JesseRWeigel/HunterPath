import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import type { Daily, Item } from "@/lib/game/types";
import { useItemUsage } from "./useItemUsage";

it.each(["potion", "rune"] as const)("consumes the same %s only once when actions are batched or stale", (type) => {
  const item: Item = { id: "one", name: type === "potion" ? "Potion" : "STR Rune", type, rarity: "common", quality: 10, stats: { HP: 10, STR: 2 } };
  const initial = { ...createInitialPlayer(), hp: 1, mp: 0, inv: [item] };
  const daily: Daily = { active: true, completed: false, completedQuests: [], penaltyArmed: false, questReputation: 0, availableQuests: [{ id: "skill", name: "Resource Manager", description: "", type: "skill", difficulty: "easy", need: 3, have: 0, expReward: 1, goldReward: 1 }] };
  const progressDaily = vi.fn();
  const logPush = vi.fn();
  const { result } = renderHook(() => {
    const [player, setPlayer] = useState(initial);
    const [, setCombatLog] = useState<string[]>([]);
    return { player, ...useItemUsage({ player, setPlayer, daily, progressDaily, logPush, playSound: vi.fn(), triggerVisualEffect: vi.fn(), triggerParticles: vi.fn(), addDamageNumber: vi.fn(), inRun: false, running: null, setCombatLog, startGate: vi.fn() }) };
  });
  const use = type === "potion" ? result.current.usePotion : result.current.useRune;
  act(() => { use(item.id); use(item.id); });
  act(() => use(item.id));
  expect(result.current.player.inv).toEqual([]);
  expect(result.current.player.hp).toBe(type === "potion" ? 11 : initial.hp);
  expect(result.current.player.stats.STR).toBe(initial.stats.STR + (type === "rune" ? 2 : 0));
  expect(progressDaily).toHaveBeenCalledTimes(1);
  expect(logPush).toHaveBeenCalledTimes(1);
});
