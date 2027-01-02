import { useState } from "react";
import { PRESTIGE_UPGRADES } from "@/lib/game/constants";

const STATS = ["STR", "AGI", "INT", "VIT", "LUCK"] as const;

interface ManageTabProps {
  player: any;
  gold: number;
  prestigeUpgrades: Record<string, number>;
  soundEnabled: boolean;
  musicEnabled: boolean;
  volume: number;
  onAllocateStat: (stat: string, amount?: number) => void;
  onTrain: (type: string) => void;
  onBuyItem: (itemId: string) => void;
  onBuyPrestigeUpgrade: (upgradeId: string) => void;
  onEquipItem: (itemId: string) => void;
  onUnequipItem: (slot: string) => void;
  onUseRune: (itemId: string) => void;
  inRun: boolean;
  onSave: () => void;
  onLoad: () => void;
  onRequestRebirth: () => void;
  onReset: () => void;
  onSetSoundEnabled: (v: boolean) => void;
  onSetMusicEnabled: (v: boolean) => void;
  onSetVolume: (v: number) => void;
}

function Accordion({ title, badge, defaultOpen = false, children }: {
  title: string;
  badge?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border border-zinc-800 rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3.5 bg-zinc-900 text-sm font-semibold text-zinc-200"
      >
        <span className="flex items-center gap-2">{title}{badge}</span>
        <span className="text-zinc-500 text-xs">{open ? "▲" : "▼"}</span>
      </button>
      {open && <div className="bg-zinc-950 px-2.5 py-3 min-[420px]:px-4">{children}</div>}
    </div>
  );
}

const RARITY_COLOR: Record<string, string> = {
  common: "text-zinc-400",
  uncommon: "text-green-400",
  rare: "text-blue-400",
  epic: "text-purple-400",
  legendary: "text-yellow-400",
};

const SLOT_LABEL: Record<string, string> = {
  weapon: "Weapon",
  armor: "Armor",
  accessory: "Accessory",
};

export function ManageTab({
  player, gold, prestigeUpgrades,
  soundEnabled, musicEnabled, volume,
  onAllocateStat, onTrain, onBuyItem, onBuyPrestigeUpgrade,
  onEquipItem, onUnequipItem, onUseRune,
  inRun, onSave, onLoad, onRequestRebirth, onReset,
  onSetSoundEnabled, onSetMusicEnabled, onSetVolume,
}: ManageTabProps) {
  const hasPoints = (player.points ?? 0) > 0;
  const level = player.level ?? 1;

  // Match real game cost formulas from HuntersPath.tsx
  const shopItems = [
    { id: "potion",    label: "Health Potion",   effect: "Restore HP in combat",   cost: 25 },
    { id: "weapon",    label: "Weapon Upgrade",  effect: "+STR",                    cost: 100 + level * 25 },
    { id: "armor",     label: "Armor Upgrade",   effect: "+VIT",                    cost: 80 + level * 20 },
    { id: "accessory", label: "Accessory Upgrade", effect: "+LUCK",                 cost: 120 + level * 30 },
  ];

  return (
    <div className="p-3 space-y-2 pb-4">
      {/* Stat points banner */}
      {hasPoints && (
        <div className="bg-violet-900/40 border border-violet-700 rounded-xl px-4 py-2.5 text-sm text-violet-300 font-semibold">
          ● {player.points} stat point{player.points !== 1 ? "s" : ""} available — allocate below
        </div>
      )}

      {/* Stats */}
      <Accordion
        title="Stats"
        defaultOpen={hasPoints}
        badge={hasPoints ? <span className="w-2 h-2 rounded-full bg-red-500 inline-block" /> : undefined}
      >
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
          {STATS.map(stat => (
            <div key={stat} className="flex items-center justify-between bg-zinc-900 rounded-lg px-2.5 py-2.5 min-w-0">
              <div className="shrink-0">
                <div className="text-xs text-zinc-500 uppercase tracking-wide">{stat}</div>
                <div className="text-lg font-bold text-zinc-100">
                  {player.stats?.[stat] ?? 0}
                </div>
              </div>
              <div className="flex gap-1 shrink-0">
                {[1, 5, 10].map(n => (
                  <button
                    key={n}
                    onClick={() => onAllocateStat(stat, n)}
                    disabled={!hasPoints}
                    className="w-9 h-9 rounded-lg bg-violet-600 text-white text-xs font-bold disabled:bg-zinc-800 disabled:text-zinc-600 flex items-center justify-center active:bg-violet-500"
                    aria-label={`Allocate ${n} point${n > 1 ? "s" : ""} to ${stat}`}
                  >
                    +{n}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 text-xs text-zinc-600 text-center">
          {player.points ?? 0} point{(player.points ?? 0) !== 1 ? "s" : ""} remaining
        </div>
      </Accordion>

      {/* Equipment */}
      <Accordion title="Equipment">
        <div className="space-y-2">
          {(["weapon", "armor", "accessory"] as const).map((slot) => {
            const item = player.equipment?.[slot];
            return (
              <div key={slot} className="flex items-center justify-between bg-zinc-900 rounded-lg px-3 py-2.5">
                <div className="min-w-0">
                  <div className="text-xs text-zinc-500 uppercase tracking-wide">{SLOT_LABEL[slot]}</div>
                  {item ? (
                    <div className={`text-sm font-medium ${RARITY_COLOR[item.rarity] ?? "text-zinc-300"}`}>
                      {item.name}
                      {item.stats && (
                        <span className="text-xs text-zinc-500 ml-1">
                          ({Object.entries(item.stats).map(([k, v]) => `+${v} ${k}`).join(", ")})
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="text-sm text-zinc-600 italic">Empty</div>
                  )}
                </div>
                {item && (
                  <button
                    onClick={() => onUnequipItem(slot)}
                    className="shrink-0 ml-2 px-2.5 py-1.5 rounded-lg bg-zinc-800 text-xs text-zinc-400 active:bg-zinc-700"
                  >
                    Unequip
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Accordion>

      {/* Inventory */}
      {(player.inv ?? []).length > 0 && (
        <Accordion title={`Inventory (${player.inv.length})`}>
          <div className="space-y-1.5">
            {(player.inv ?? []).map((item: any) => (
              <div key={item.id} className="flex items-center justify-between bg-zinc-900 rounded-lg px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className={`text-sm font-medium ${RARITY_COLOR[item.rarity] ?? "text-zinc-300"}`}>
                    {item.name}
                  </div>
                  <div className="text-xs text-zinc-500">
                    {item.type}
                    {item.stats && (
                      <span className="ml-1">
                        ({Object.entries(item.stats).map(([k, v]) => `+${v} ${k}`).join(", ")})
                      </span>
                    )}
                  </div>
                </div>
                {item.type === "equipment" && item.equipmentSlot && (
                  <button
                    onClick={() => onEquipItem(item.id)}
                    className="shrink-0 ml-2 px-3 py-1.5 rounded-lg bg-violet-600 text-xs text-white font-semibold active:bg-violet-500"
                  >
                    Equip
                  </button>
                )}
                {item.type === "rune" && (
                  <button
                    onClick={() => onUseRune(item.id)}
                    className="shrink-0 ml-2 px-3 py-1.5 rounded-lg bg-emerald-700 text-xs text-white font-semibold active:bg-emerald-600"
                  >
                    Use
                  </button>
                )}
              </div>
            ))}
          </div>
        </Accordion>
      )}

      {/* Training */}
      <Accordion title="Training">
        <div className="space-y-2">
          {[
            { id: "physical",   label: "Physical Training", reward: "+8–15 EXP",             color: "text-green-400" },
            { id: "mental",     label: "Mental Training",   reward: "+6–12 EXP",             color: "text-blue-400" },
            { id: "meditation", label: "Meditation",        reward: "–Fatigue · +4–8 EXP",  color: "text-purple-400" },
            { id: "work",       label: "Work Job",          reward: "+15–35₲ · +3–8 EXP",   color: "text-yellow-400" },
          ].map(({ id, label, reward, color }) => (
            <button
              key={id}
              onClick={() => onTrain(id)}
              className="w-full flex items-center justify-between bg-zinc-900 rounded-lg px-4 py-3 active:bg-zinc-800 text-left"
            >
              <span className="text-sm text-zinc-200">{label}</span>
              <span className={`text-xs ${color}`}>{reward}</span>
            </button>
          ))}
        </div>
      </Accordion>

      {/* Hunter Shop */}
      <Accordion title="Hunter Shop">
        <div className="space-y-2">
          {shopItems.map(({ id, label, effect, cost }) => (
            <button
              key={id}
              onClick={() => onBuyItem(id)}
              disabled={gold < cost}
              className="w-full flex items-center justify-between bg-zinc-900 rounded-lg px-4 py-3 disabled:opacity-40 active:bg-zinc-800 text-left"
            >
              <div>
                <div className="text-sm text-zinc-200">{label}</div>
                <div className="text-xs text-zinc-500">{effect}</div>
              </div>
              <span className={`text-sm font-bold ${gold >= cost ? "text-yellow-400" : "text-zinc-600"}`}>
                {cost}₲
              </span>
            </button>
          ))}
        </div>
      </Accordion>

      {/* Prestige Shop — same upgrades, costs, and limits as desktop. */}
      {((player.rebirths ?? 0) > 0 || (player.prestigePoints ?? 0) > 0) && (
        <Accordion title={`Prestige Shop  ⚡${player.prestigePoints ?? 0} PP`}>
          <div className="space-y-2">
            {PRESTIGE_UPGRADES.map(upgrade => {
              const level = prestigeUpgrades[upgrade.id] || 0;
              const maxed = level >= upgrade.maxLevel;
              const cost = upgrade.costPer * (level + 1);
              return (
                <div key={upgrade.id} className="flex items-center justify-between gap-2 bg-zinc-900 rounded-lg px-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-purple-200">{upgrade.name}</p>
                    <p className="text-xs text-purple-400">Lv {level}/{upgrade.maxLevel}</p>
                    <p className="text-xs text-zinc-400">{upgrade.description}</p>
                  </div>
                  <button
                    disabled={maxed || (player.prestigePoints ?? 0) < cost}
                    onClick={() => onBuyPrestigeUpgrade(upgrade.id)}
                    aria-label={maxed ? `${upgrade.name} max level` : `Buy ${upgrade.name} for ${cost} PP`}
                    className="shrink-0 rounded-lg bg-violet-700 px-3 py-2 text-xs font-bold text-white active:bg-violet-500 disabled:bg-zinc-800 disabled:text-zinc-500"
                  >
                    {maxed ? "MAX" : `${cost} PP`}
                  </button>
                </div>
              );
            })}
          </div>
        </Accordion>
      )}

      {/* Settings */}
      <Accordion title="Settings">
        <div className="space-y-2">
          {/* Audio */}
          <div className="flex gap-2">
            <button
              onClick={() => onSetSoundEnabled(!soundEnabled)}
              className={`flex-1 rounded-lg py-2.5 text-sm font-medium ${soundEnabled ? "bg-violet-700 text-white" : "bg-zinc-800 text-zinc-500"}`}
            >
              Sound {soundEnabled ? "ON" : "OFF"}
            </button>
            <button
              onClick={() => onSetMusicEnabled(!musicEnabled)}
              className={`flex-1 rounded-lg py-2.5 text-sm font-medium ${musicEnabled ? "bg-violet-700 text-white" : "bg-zinc-800 text-zinc-500"}`}
            >
              Music {musicEnabled ? "ON" : "OFF"}
            </button>
          </div>
          <input
            type="range" min="0" max="1" step="0.05"
            value={volume}
            onChange={e => onSetVolume(Number(e.target.value))}
            className="w-full accent-violet-500"
            aria-label="Volume"
          />
          {/* Save / Load */}
          <div className="flex gap-2">
            <button onClick={onSave} disabled={inRun} className="flex-1 bg-zinc-800 rounded-lg py-2.5 text-sm text-zinc-200 active:bg-zinc-700 disabled:opacity-40">
              Save Game
            </button>
            <button onClick={onLoad} disabled={inRun} className="flex-1 bg-zinc-800 rounded-lg py-2.5 text-sm text-zinc-200 active:bg-zinc-700 disabled:opacity-40">
              Load Game
            </button>
          </div>
          {inRun && (
            <p className="text-xs text-zinc-400">Finish the current gate before saving or loading.</p>
          )}
          {/* Rebirth */}
          {(player.level ?? 0) >= 50 && (
            <button
              onClick={onRequestRebirth}
              className="w-full bg-amber-900/50 border border-amber-700 rounded-lg py-3 text-sm text-amber-300 font-semibold active:bg-amber-900"
            >
              ⚡ Rebirth  (Level {player.level})
            </button>
          )}
          {/* Reset */}
          <button
            onClick={onReset}
            className="w-full bg-zinc-900 border border-red-900/60 rounded-lg py-2.5 text-sm text-red-500 active:border-red-700"
          >
            Reset Game
          </button>
        </div>
      </Accordion>
    </div>
  );
}
