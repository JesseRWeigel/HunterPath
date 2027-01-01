import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import { initialGameTime } from "@/lib/game/questSystem";
import type { Gate } from "@/lib/game/types";
import { useGameTime } from "./useGameTime";
import { useLevelUp } from "./useLevelUp";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("awards passive day XP through normal level progression", () => {
  const noop = vi.fn();
  const { result } = renderHook(() => {
    const [player, setPlayer] = useState(() => ({ ...createInitialPlayer(), exp: 10, expNext: 24, points: 0 }));
    const [gameTime, setGameTime] = useState(initialGameTime);
    const [log, setLog] = useState<string[]>([]);
    const [, setGates] = useState<Gate[]>([]);
    const { handleLevelGain } = useLevelUp({
      player, setPlayer, setGates, logPush: noop, playSound: noop,
      hapticHeavy: noop, triggerParticles: noop, triggerVisualEffect: noop, runAchievementCheck: noop,
    });
    useGameTime({ gameTime, setGameTime, setLog, handleLevelGain });
    return { player, gameTime, log };
  });
  act(() => vi.advanceTimersByTime(30000));
  expect(result.current.gameTime.day).toBe(2);
  expect(result.current.player.level).toBe(2);
  expect(result.current.player.exp).toBe(0);
  expect(result.current.player.points).toBe(5);
  expect(result.current.log.filter(entry => entry.includes("+14 EXP"))).toHaveLength(1);
  act(() => vi.advanceTimersByTime(30000));
  expect(result.current.gameTime.day).toBe(3);
  expect(result.current.player.exp).toBe(16);
  expect(result.current.player.points).toBe(5);
});

it("grants one reward per elapsed day, including batched ticks and a date rollover", () => {
  vi.spyOn(Math, "random").mockReturnValue(0.9);
  vi.setSystemTime(new Date(2027, 0, 1, 12));
  const handleLevelGain = vi.fn();
  const { result } = renderHook(() => {
    const [gameTime, setGameTime] = useState(initialGameTime);
    const [log, setLog] = useState<string[]>([]);
    useGameTime({ gameTime, setGameTime, setLog, handleLevelGain });
    return { gameTime, log };
  });
  act(() => vi.advanceTimersByTime(30000));
  expect(result.current.gameTime.day).toBe(1);
  expect(handleLevelGain).not.toHaveBeenCalled();

  vi.setSystemTime(new Date(2027, 0, 2, 12));
  act(() => vi.advanceTimersByTime(60000));
  expect(result.current.gameTime.day).toBe(2);
  expect(handleLevelGain.mock.calls).toEqual([[14]]);
  vi.spyOn(Math, "random").mockReturnValue(0);
  act(() => vi.advanceTimersByTime(60000));
  expect(result.current.gameTime.day).toBe(4);
  expect(handleLevelGain.mock.calls).toEqual([[14], [16], [18]]);
  expect(result.current.log.filter(entry => entry.includes("EXP"))).toHaveLength(3);
});
