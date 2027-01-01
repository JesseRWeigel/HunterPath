import { useEffect, useLayoutEffect, useRef } from "react";
import { getCurrentGameDate } from "@/lib/game/questSystem";
import type { GameTime } from "@/lib/game/types";

/**
 * useGameTime — advances the game clock and grants passive XP through normal
 * level progression when a new day begins.
 */
export function useGameTime({
  gameTime,
  setGameTime,
  setLog,
  handleLevelGain,
}: {
  gameTime: GameTime;
  setGameTime: React.Dispatch<React.SetStateAction<GameTime>>;
  setLog: React.Dispatch<React.SetStateAction<string[]>>;
  handleLevelGain: (exp: number) => void;
}) {
  const latestTime = useRef(gameTime);
  const gainExp = useRef(handleLevelGain);
  useLayoutEffect(() => {
    latestTime.current = gameTime;
    gainExp.current = handleLevelGain;
  }, [gameTime, handleLevelGain]);

  useEffect(() => {
    const timer = setInterval(() => {
      const previous = latestTime.current;
      const currentRealDate = getCurrentGameDate();
      if (currentRealDate === previous.currentDate && Math.random() >= 0.1) return;

      const newDay = previous.day + 1;
      const next = {
        day: newDay,
        currentDate: currentRealDate,
        lastReset: currentRealDate,
      };
      // Advance once per interval, even if React batches multiple ticks.
      // Keep XP and log side effects outside the replayable state updater.
      latestTime.current = next;
      setGameTime(next);
      setLog((l) => [`Day ${newDay} begins.`, ...l].slice(0, 120));

      const passiveExp = Math.floor(10 + newDay * 2);
      gainExp.current(passiveExp);
      setLog((l) => [`+${passiveExp} EXP for surviving another day`, ...l].slice(0, 120));
    }, 30000);

    return () => clearInterval(timer);
  }, [setGameTime, setLog]);
}
