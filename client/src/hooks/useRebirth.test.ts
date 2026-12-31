import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import type { Gate } from "@/lib/game/types";
import { useRebirth } from "./useRebirth";

function setup(points: number, upgrades: Record<string, number> = {}) {
  const logPush = vi.fn();
  const hook = renderHook(() => {
    const [player, setPlayer] = useState(() => ({ ...createInitialPlayer(), prestigePoints: points }));
    const [prestigeUpgrades, setPrestigeUpgrades] = useState(upgrades);
    const [, setGold] = useState(0);
    const [, setGates] = useState<Gate[]>([]);
    const [, setRebirthModalOpen] = useState(false);
    return { player, prestigeUpgrades, ...useRebirth({ player, setPlayer, setGold, setGates, setRebirthModalOpen, prestigeUpgrades, setPrestigeUpgrades, logPush }) };
  });
  return { ...hook, logPush };
}

it("charges the increasing cost for batched upgrades and rejects unaffordable purchases", () => {
  const { result, logPush } = setup(100);
  act(() => {
    result.current.buyPrestigeUpgrade("exp_boost");
    result.current.buyPrestigeUpgrade("exp_boost");
  });
  expect(result.current.player.prestigePoints).toBe(50);
  expect(result.current.prestigeUpgrades.exp_boost).toBe(1);
  expect(logPush).toHaveBeenCalledWith("Not enough Prestige Points. Need 100 PP.");
});

it("reserves a shared prestige balance across different upgrade types", () => {
  const { result } = setup(50);
  act(() => {
    result.current.buyPrestigeUpgrade("exp_boost");
    result.current.buyPrestigeUpgrade("gold_boost");
  });
  expect(result.current.player.prestigePoints).toBe(0);
  expect(result.current.prestigeUpgrades).toEqual({ exp_boost: 1 });
});

it("cannot exceed the maximum level in a single batch", () => {
  const { result } = setup(1500, { exp_boost: 9 });
  act(() => {
    result.current.buyPrestigeUpgrade("exp_boost");
    result.current.buyPrestigeUpgrade("exp_boost");
  });
  expect(result.current.player.prestigePoints).toBe(1000);
  expect(result.current.prestigeUpgrades.exp_boost).toBe(10);
});

it("allows two affordable purchases at their correct escalating price and persists both", () => {
  const { result } = setup(150);
  act(() => {
    result.current.buyPrestigeUpgrade("exp_boost");
    result.current.buyPrestigeUpgrade("exp_boost");
  });
  expect(result.current.player.prestigePoints).toBe(0);
  expect(result.current.prestigeUpgrades.exp_boost).toBe(2);
  expect(JSON.parse(localStorage.getItem("hunters-path-prestige-upgrades")!)).toEqual({ exp_boost: 2 });
});
