import { useCallback, useLayoutEffect, useRef } from "react";
import { clamp, rand } from "@/lib/game/gameUtils";
import { RANKS } from "@/lib/game/gateSystem";
import { makeGate } from "@/lib/game/gateSystem";
import type { Player, Item, Gate, Daily } from "@/lib/game/types";
import type { ParticlePreset } from "@/lib/particles";

type BossRank = (typeof RANKS)[number];

/**
 * useItemUsage — extracts usePotion, useRune, useKey functions.
 */
export function useItemUsage({
  player,
  setPlayer,
  playSound,
  triggerVisualEffect,
  triggerParticles,
  addDamageNumber,
  logPush,
  inRun,
  running,
  setCombatLog,
  daily,
  progressDaily,
  startGate,
}: {
  player: Player;
  setPlayer: React.Dispatch<React.SetStateAction<Player>>;
  playSound: (sound: string) => void;
  triggerVisualEffect: (effect: string) => void;
  triggerParticles: (preset: ParticlePreset, x?: string, y?: string) => void;
  addDamageNumber: (amount: number, type: "damage" | "heal" | "critical" | "block", side: "player" | "enemy") => void;
  logPush: (msg: string) => void;
  inRun: boolean;
  running: { gate: Gate; boss: any; hpEnemy: number; tick: number } | null;
  setCombatLog: React.Dispatch<React.SetStateAction<string[]>>;
  daily: Daily;
  progressDaily: (id: string) => void;
  startGate: (g: Gate) => boolean;
}) {
  // React may batch multiple clicks before the updated inventory is rendered.
  // Claim the item synchronously and let even older callbacks see the latest
  // inventory, so one consumable cannot give multiple rewards.
  const inventory = useRef({ source: player.inv, remaining: player.inv });
  if (inventory.current.source !== player.inv) {
    inventory.current = { source: player.inv, remaining: player.inv };
  }
  const claimItem = useCallback((itemId: string, type: Item["type"]) => {
    const item = inventory.current.remaining.find((i) => i.id === itemId && i.type === type);
    if (!item) return undefined;
    inventory.current.remaining = inventory.current.remaining.filter((i) => i.id !== itemId);
    return item;
  }, []);

  const usePotion = useCallback(
    (itemId: string) => {
      const item = claimItem(itemId, "potion");
      if (!item) return;

      const hpHeal = item.stats?.HP ?? Math.floor(player.maxHp * 0.5);
      const mpHeal = Math.floor(player.maxMp * 0.3);

      setPlayer((p) => p.inv.some((i) => i.id === itemId && i.type === "potion") ? ({
        ...p,
        hp: clamp(p.hp + hpHeal, 0, p.maxHp),
        mp: clamp(p.mp + mpHeal, 0, p.maxMp),
        inv: p.inv.filter((i: Item) => i.id !== itemId),
      }) : p);

      triggerVisualEffect("healFlash");
      playSound("heal");
      triggerParticles("heal", "25%", "40%");

      if (inRun && running) {
        setCombatLog((log) => [
          ...log.slice(-7),
          `Hunter uses a potion! +${hpHeal} HP, +${mpHeal} MP`,
        ]);
      }

      logPush(
        "You used a potion. 体力回復 (tairyoku kaifuku): vitality restored.",
      );

      if (daily.active && !daily.completed) {
        const resourceQuest = daily.availableQuests.find(
          (q) => q.type === "skill" && q.name.includes("Resource Manager"),
        );
        if (resourceQuest) {
          progressDaily(resourceQuest.id);
        }
      }
    },
    [claimItem, player, setPlayer, playSound, triggerVisualEffect, triggerParticles, logPush, inRun, running, setCombatLog, daily, progressDaily],
  );

  const useRune = useCallback(
    (itemId: string) => {
      const item = claimItem(itemId, "rune");
      if (!item) return;

      const runeName = item.name;

      let statType: keyof Player["stats"] | null = null;
      if (runeName.includes("STR")) statType = "STR";
      else if (runeName.includes("AGI")) statType = "AGI";
      else if (runeName.includes("INT")) statType = "INT";
      else if (runeName.includes("VIT")) statType = "VIT";
      else if (runeName.includes("LUCK")) statType = "LUCK";
      else if (item.stats) {
        const statKey = Object.keys(item.stats).find((k) =>
          ["STR", "AGI", "INT", "VIT", "LUCK"].includes(k),
        );
        if (statKey) statType = statKey as keyof Player["stats"];
      }
      if (!statType) {
        const statKeys: (keyof Player["stats"])[] = [
          "STR",
          "AGI",
          "INT",
          "VIT",
          "LUCK",
        ];
        statType = statKeys[rand(0, statKeys.length - 1)];
      }

      let statBoost = 1;
      if (item.stats && item.stats[statType]) {
        statBoost = Math.max(1, item.stats[statType]!);
      } else {
        const rankMatch = runeName.match(/([A-Z])-grade/);
        const rankIdx = rankMatch
          ? Math.max(0, RANKS.indexOf(rankMatch[1] as BossRank))
          : 0;
        const baseBoost = rankIdx + 1;
        statBoost = Math.max(1, baseBoost + rand(-1, 1));
      }

      setPlayer((p) => p.inv.some((i) => i.id === itemId && i.type === "rune") ? ({
        ...p,
        stats: {
          ...p.stats,
          [statType!]: p.stats[statType!] + statBoost,
        },
        inv: p.inv.filter((i: Item) => i.id !== itemId),
      }) : p);

      logPush(
        `Used ${item.name}! +${statBoost} ${statType} permanently. 魔力強化 (maryoku kyōka): magical enhancement.`,
      );
      playSound("rune_use");

      if (daily.active && !daily.completed) {
        const resourceQuest = daily.availableQuests.find(
          (q) => q.type === "skill" && q.name.includes("Resource Manager"),
        );
        if (resourceQuest) {
          progressDaily(resourceQuest.id);
        }
      }
    },
    [claimItem, player, setPlayer, playSound, logPush, daily, progressDaily],
  );

  // Use the latest committed gate callback and reserve the key only when
  // the combat engine accepts entry (not when an intro/run is already active).
  const keyEntry = useRef({ remaining: player.keys, startGate });
  useLayoutEffect(() => {
    keyEntry.current = { remaining: player.keys, startGate };
  });
  const useKey = useCallback(() => {
    if (keyEntry.current.remaining <= 0) return;
    const rankIdx = clamp(rand(1, 3), 0, RANKS.length - 1);
    const g = makeGate(rankIdx);
    if (!keyEntry.current.startGate({ ...g, name: `Instant Dungeon: ${g.name}` })) return;
    keyEntry.current.remaining--;
    setPlayer((p) => ({ ...p, keys: p.keys - 1 }));
  }, [setPlayer]);

  return { usePotion, useRune, useKey };
}
