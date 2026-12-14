import React from 'react';
import {
  ArrowUpCircle,
  Atom,
  Check,
  DollarSign,
  Lock,
  Rocket,
  X,
} from 'lucide-react';
import {
  GameHudState,
  MISSILE_SPECS,
  MissileTypeId,
} from '../game/types';

interface UraniumGeneratorModalProps {
  hud: GameHudState;
  onClose: () => void;
  onSellUranium: () => void;
  onUpgradeGenerator: () => void;
  onSelectOrUnlockMissile: (id: MissileTypeId) => void;
}

export const UraniumGeneratorModal: React.FC<UraniumGeneratorModalProps> = ({
  hud,
  onClose,
  onSellUranium,
  onUpgradeGenerator,
  onSelectOrUnlockMissile,
}) => {
  const saleValue = Math.round(
    Math.floor(hud.uraniumKg * 10) / 10 * hud.uraniumPricePerKg,
  );
  const fillPct = Math.min(
    100,
    Math.round((hud.uraniumKg / Math.max(1, hud.uraniumCapacity)) * 100),
  );
  const canSell = hud.uraniumKg >= 0.5;
  const maxGenLevel = hud.generatorLevel >= 6;
  const canUpgrade = !maxGenLevel && hud.cash >= hud.generatorUpgradeCost;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-auto"
      style={{ backgroundColor: 'rgba(5, 8, 12, 0.74)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl border border-slate-700/80 shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'rgba(11, 15, 21, 0.96)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <Atom className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="font-display text-base font-bold tracking-wide text-slate-100">
                Uranium Refinery & Missile Arsenal
              </h2>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span>Level {hud.generatorLevel} Centrifuge</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tech tabular-nums text-emerald-400">
                  +{hud.uraniumRate} kg/s
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tech tabular-nums text-amber-300">
                  Cash ${hud.cash}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <X className="w-4 h-4" />
            <span>Close</span>
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex flex-col gap-5">
          {/* Uranium Refinery Controls */}
          <div className="flex flex-col gap-3 pb-4 border-b border-slate-800">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">
                Refined U-235 Hopper
              </span>
              <span className="font-mono-tech tabular-nums text-emerald-300">
                {hud.uraniumKg.toFixed(1)} / {hud.uraniumCapacity} kg ({fillPct}%)
              </span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-150"
                style={{ width: `${fillPct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={!canSell}
                onClick={onSellUranium}
                className="flex-1 min-w-[180px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <DollarSign className="w-4 h-4" />
                <span>Sell All Uranium (+${saleValue})</span>
              </button>

              <button
                type="button"
                disabled={!canUpgrade}
                onClick={onUpgradeGenerator}
                className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-amber-500/50 bg-amber-950/40 hover:bg-amber-900/50 disabled:border-slate-800 disabled:bg-slate-900 disabled:text-slate-500 text-amber-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowUpCircle className="w-4 h-4" />
                <span>
                  {maxGenLevel
                    ? 'Centrifuge Maxed'
                    : `Upgrade Centrifuge ($${hud.generatorUpgradeCost})`}
                </span>
              </button>
            </div>
          </div>

          {/* Unlockable Missile Arsenal */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-100">
                Missile Hangar — Pad-01 Loadout
              </h3>
              <span className="text-xs text-slate-400">
                Select an unlocked warhead to mount on Launch Pad-01
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {MISSILE_SPECS.map((spec) => {
                const isUnlocked = hud.unlockedMissiles.includes(spec.id);
                const isEquipped = hud.selectedMissileId === spec.id;
                const canAfford = hud.cash >= spec.cost;

                return (
                  <div
                    key={spec.id}
                    className={`flex flex-col justify-between gap-3 p-3.5 rounded-lg border transition-colors ${
                      isEquipped
                        ? 'border-amber-400/70 bg-slate-900/90'
                        : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-bold text-slate-100">
                          {spec.name}
                        </span>
                        <span
                          className="font-mono-tech text-xs font-semibold tabular-nums"
                          style={{ color: spec.accentHex }}
                        >
                          {isEquipped
                            ? 'Mounted'
                            : isUnlocked
                              ? 'Owned'
                              : `$${spec.cost}`}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {spec.subtitle}
                      </p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono-tech tabular-nums text-slate-300">
                        <span>Blast {spec.blastRadius}m</span>
                        <span className="text-slate-600">·</span>
                        <span>Flight {spec.flightDuration}s</span>
                        <span className="text-slate-600">·</span>
                        <span className="text-emerald-400">
                          +${spec.bountyCash} bounty
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isEquipped || (!isUnlocked && !canAfford)}
                      onClick={() => onSelectOrUnlockMissile(spec.id)}
                      className={`flex items-center justify-center gap-1.5 w-full py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        isEquipped
                          ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40 cursor-default'
                          : isUnlocked
                            ? 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700'
                            : canAfford
                              ? 'bg-amber-600 hover:bg-amber-500 text-white'
                              : 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed'
                      }`}
                    >
                      {isEquipped ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Mounted on Pad</span>
                        </>
                      ) : isUnlocked ? (
                        <>
                          <Rocket className="w-3.5 h-3.5" />
                          <span>Mount Missile</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5" />
                          <span>Unlock (${spec.cost})</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
