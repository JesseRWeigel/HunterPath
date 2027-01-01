import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createInitialPlayer } from "@/lib/game/gameLogic";
import { generateDailyQuests } from "@/lib/game/questSystem";
import type { Daily, Player } from "@/lib/game/types";
import { useDailyQuests } from "./useDailyQuests";

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

it("does not replace forfeited quests until the next local calendar day", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 22, 23, 57));
  const today = new Date().toDateString();
  const initial: Daily = {
    active: true,
    availableQuests: generateDailyQuests(1, 42),
    completedQuests: [],
    completed: false,
    penaltyArmed: false,
    questReputation: 42,
    lastResetDate: today,
  };
  const logPush = vi.fn();
  const runAchievementCheck = vi.fn();

  const { result, unmount } = renderHook(() => {
    const [daily, setDaily] = useState(initial);
    const [player, setPlayer] = useState<Player>(createInitialPlayer);
    const [gold, setGold] = useState(0);
    const actions = useDailyQuests({
      daily, setDaily, player, setPlayer, gold, setGold, logPush, runAchievementCheck, handleLevelGain: vi.fn(),
    });
    return { daily, ...actions };
  });

  act(() => result.current.forfeitDaily());
  expect(result.current.daily).toMatchObject({ active: false, penaltyArmed: true });

  act(() => vi.advanceTimersByTime(60_000));
  expect(result.current.daily).toMatchObject({
    active: false,
    availableQuests: [],
    penaltyArmed: true,
    lastResetDate: today,
    questReputation: 42,
  });
  expect(logPush).toHaveBeenCalledTimes(1);

  act(() => vi.advanceTimersByTime(120_000));
  expect(result.current.daily).toMatchObject({
    active: true,
    penaltyArmed: false,
    lastResetDate: new Date().toDateString(),
    questReputation: 42,
  });
  expect(result.current.daily.availableQuests).toHaveLength(5);
  expect(logPush).toHaveBeenCalledTimes(2);
  unmount();
});

it("preserves completed daily quests when asked to forfeit", () => {
  const today = new Date().toDateString();
  const quests = generateDailyQuests(1, 42);
  const initial: Daily = {
    active: true,
    availableQuests: quests,
    completedQuests: quests.map((quest) => quest.id),
    completed: true,
    penaltyArmed: false,
    questReputation: 42,
    lastResetDate: today,
  };
  const logPush = vi.fn();
  const { result } = renderHook(() => {
    const [daily, setDaily] = useState(initial);
    const [player, setPlayer] = useState<Player>(createInitialPlayer);
    const [gold, setGold] = useState(0);
    const actions = useDailyQuests({
      daily, setDaily, player, setPlayer, gold, setGold, logPush,
      runAchievementCheck: vi.fn(), handleLevelGain: vi.fn(),
    });
    return { daily, ...actions };
  });
  act(() => result.current.forfeitDaily());
  expect(result.current.daily).toEqual(initial);
  expect(logPush).not.toHaveBeenCalled();
});

it("ignores queued combat progress after daily quests have been forfeited", () => {
  const today = new Date().toDateString();
  const quests = generateDailyQuests(1, 42);
  const initial: Daily = {
    active: true,
    availableQuests: quests,
    completedQuests: [],
    completed: false,
    penaltyArmed: false,
    questReputation: 42,
    lastResetDate: today,
  };
  const logPush = vi.fn();
  const runAchievementCheck = vi.fn();
  const { result } = renderHook(() => {
    const [daily, setDaily] = useState(initial);
    const [player, setPlayer] = useState<Player>(createInitialPlayer);
    const [gold, setGold] = useState(0);
    return {
      daily, player, gold,
      ...useDailyQuests({ daily, setDaily, player, setPlayer, gold, setGold, logPush, runAchievementCheck, handleLevelGain: vi.fn() }),
    };
  });

  const before = result.current.player;
  const combatProgress = result.current.trackQuestProgress;
  act(() => result.current.forfeitDaily());
  const forfeited = result.current.daily;
  act(() => combatProgress("monster_defeated"));

  expect(result.current.daily).toBe(forfeited);
  expect(result.current.daily).toMatchObject({ active: false, completed: false, penaltyArmed: true });
  expect(result.current.player).toBe(before);
  expect(result.current.gold).toBe(0);
  expect(logPush.mock.calls).toEqual([["Daily quests forfeited."]]);
  expect(runAchievementCheck).not.toHaveBeenCalled();
});

it("does not forfeit a quest set completed by an earlier queued action", () => {
  const today = new Date().toDateString();
  const quest = { ...generateDailyQuests(1, 42)[0], have: 0, need: 1, expReward: 50 };
  const initial: Daily = {
    active: true, availableQuests: [quest], completedQuests: [], completed: false,
    penaltyArmed: false, questReputation: 42, lastResetDate: today,
  };
  const logPush = vi.fn();
  const handleLevelGain = vi.fn();
  const runAchievementCheck = vi.fn();
  const { result } = renderHook(() => {
    const [daily, setDaily] = useState(initial);
    const [player, setPlayer] = useState<Player>(createInitialPlayer);
    const [gold, setGold] = useState(0);
    return {
      daily, gold,
      ...useDailyQuests({ daily, setDaily, player, setPlayer, gold, setGold, logPush, runAchievementCheck, handleLevelGain }),
    };
  });

  act(() => {
    result.current.progressDaily(quest.id);
    result.current.forfeitDaily();
  });

  expect(result.current.daily).toMatchObject({
    active: true, completed: true, penaltyArmed: false,
    completedQuests: [quest.id],
    questReputation: 42 + Math.floor(quest.expReward / 10),
  });
  expect(result.current.gold).toBe(quest.goldReward);
  expect(handleLevelGain).toHaveBeenCalledTimes(1);
  expect(runAchievementCheck).toHaveBeenCalledTimes(1);
  expect(logPush).not.toHaveBeenCalledWith("Daily quests forfeited.");
});

it("awards the same daily reputation regardless of the order quests are completed", () => {
  const today = new Date().toDateString();
  const quests = generateDailyQuests(1, 42).slice(0, 2).map((quest, index) => ({
    ...quest, have: 0, need: 1, expReward: index === 0 ? 20 : 80,
  }));
  const initial: Daily = {
    active: true, availableQuests: quests, completedQuests: [], completed: false,
    penaltyArmed: false, questReputation: 42, lastResetDate: today,
  };

  function finish(order: number[]) {
    const handleLevelGain = vi.fn();
    const { result, unmount } = renderHook(() => {
      const [daily, setDaily] = useState(initial);
      const [player, setPlayer] = useState<Player>(createInitialPlayer);
      const [gold, setGold] = useState(0);
      return {
        daily, gold,
        ...useDailyQuests({ daily, setDaily, player, setPlayer, gold, setGold,
          logPush: vi.fn(), runAchievementCheck: vi.fn(), handleLevelGain }),
      };
    });
    act(() => result.current.progressDaily(quests[order[0]].id));
    expect(result.current.daily.questReputation).toBe(42);
    act(() => result.current.progressDaily(quests[order[1]].id));
    const final = result.current;
    expect(final.daily.completed).toBe(true);
    expect(final.gold).toBe(quests.reduce((total, quest) => total + quest.goldReward, 0));
    expect(handleLevelGain.mock.calls.flat()).toEqual(order.map(index => quests[index].expReward));
    unmount();
    return final.daily.questReputation;
  }

  expect([finish([0, 1]), finish([1, 0])]).toEqual([52, 52]);
});
