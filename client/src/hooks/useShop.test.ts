import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import { useShop } from "./useShop";

function setup(initialGold: number) {
  const logPush = vi.fn();
  const hook = renderHook(() => {
    const [player, setPlayer] = useState(createInitialPlayer);
    const [gold, setGold] = useState(initialGold);
    return { player, gold, setGold, ...useShop({ player, setPlayer, gold, setGold, logPush }) };
  });
  return { ...hook, logPush };
}

it("charges for only one potion when two purchases are queued with 25 gold", () => {
  const { result, logPush } = setup(25);
  const initialInventory = result.current.player.inv.length;
  act(() => {
    result.current.buyPotion();
    result.current.buyPotion();
  });
  expect(result.current.gold).toBe(0);
  expect(result.current.player.inv).toHaveLength(initialInventory + 1);
  expect(logPush.mock.calls.filter(([msg]) => msg.includes("Purchased"))).toHaveLength(1);
});

it("shares the same balance between queued potion and upgrade purchases", () => {
  const { result } = setup(125);
  const str = result.current.player.stats.STR;
  act(() => {
    result.current.buyPotion();
    result.current.buyUpgrade("weapon");
  });
  expect(result.current.gold).toBe(100);
  expect(result.current.player.stats.STR).toBe(str);
});

it("allows multiple affordable purchases and fresh funds after a render", () => {
  const { result } = setup(50);
  const initialInventory = result.current.player.inv.length;
  act(() => {
    result.current.buyPotion();
    result.current.buyPotion();
  });
  expect(result.current.gold).toBe(0);
  expect(result.current.player.inv).toHaveLength(initialInventory + 2);
  act(() => result.current.setGold(125));
  const str = result.current.player.stats.STR;
  act(() => result.current.buyUpgrade("weapon"));
  expect(result.current.gold).toBe(0);
  expect(result.current.player.stats.STR).toBe(str + 3);
});

it("reconciles purchases with earnings in the same render even when gold is unchanged", () => {
  const { result } = setup(25);
  const initialInventory = result.current.player.inv.length;
  act(() => {
    result.current.buyPotion();
    result.current.setGold(g => g + 25);
  });
  expect(result.current.gold).toBe(25);
  act(() => result.current.buyPotion());
  expect(result.current.gold).toBe(0);
  expect(result.current.player.inv).toHaveLength(initialInventory + 2);
});
