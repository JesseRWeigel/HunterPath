import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import { useSpiritBinding } from "./useSpiritBinding";

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it("honors the automatic combat binding roll instead of rerolling it during animation", () => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.99);
  const noop = () => {};
  const recordSpiritBinding = vi.fn();
  const { result } = renderHook(() => {
    const [player, setPlayer] = useState(createInitialPlayer);
    return { player, ...useSpiritBinding({
      player, setPlayer, running: null, setCombatResult: noop, playSound: noop,
      hapticSuccess: noop, hapticWarning: noop, triggerParticles: noop, logPush: noop,
      recordSpiritBinding, runAchievementCheck: noop,
    }) };
  });
  // The combat engine has already rolled a successful binding (including prestige).
  act(() => result.current.startSpiritBindingSequence("Boss", "E", 100, true));
  act(() => vi.advanceTimersByTime(5000));
  expect(result.current.spiritBindingState.phase).toBe("success");
  expect(result.current.player.spirits).toHaveLength(1);
  expect(recordSpiritBinding).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(2000));
  expect(result.current.spiritBindingState.isActive).toBe(false);
  expect(result.current.player.spirits).toHaveLength(1);
});

it("keeps a failed attempt failed and does not award a spirit or statistics", () => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  const noop = () => {};
  const recordSpiritBinding = vi.fn();
  const { result } = renderHook(() => {
    const [player, setPlayer] = useState(createInitialPlayer);
    return { player, ...useSpiritBinding({
      player, setPlayer, running: null, setCombatResult: noop, playSound: noop,
      hapticSuccess: noop, hapticWarning: noop, triggerParticles: noop, logPush: noop,
      recordSpiritBinding, runAchievementCheck: noop,
    }) };
  });
  act(() => result.current.startSpiritBindingSequence("Boss", "E", 100, false));
  act(() => vi.advanceTimersByTime(7000));
  expect(result.current.spiritBindingState.isActive).toBe(false);
  expect(result.current.player.spirits).toHaveLength(0);
  expect(recordSpiritBinding).not.toHaveBeenCalled();
});

it("charges a manual attempt once and awards only one spirit", () => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.1);
  const noop = () => {};
  const recordSpiritBinding = vi.fn();
  const { result } = renderHook(() => {
    const [player, setPlayer] = useState(createInitialPlayer);
    return { player, ...useSpiritBinding({
      player, setPlayer, running: null, setCombatResult: noop, playSound: noop,
      hapticSuccess: noop, hapticWarning: noop, triggerParticles: noop, logPush: noop,
      recordSpiritBinding, runAchievementCheck: noop,
    }) };
  });
  const mp = result.current.player.mp;
  act(() => result.current.tryBinding(0));
  expect(result.current.player.mp).toBe(mp - 10);
  act(() => vi.advanceTimersByTime(7000));
  expect(result.current.player.spirits).toHaveLength(1);
  expect(recordSpiritBinding).toHaveBeenCalledTimes(1);
});
