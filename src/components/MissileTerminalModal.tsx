import React from 'react';
import { Check, Fuel, Lock, Rocket, X } from 'lucide-react';
import { PAD_ORIGIN } from '../game/noise';
import {
  GameHudState,
  MISSILE_SPECS,
  MissileTypeId,
  calculateRequiredFuel,
} from '../game/types';

interface MissileTerminalModalProps {
  hud: GameHudState;
  onClose: () => void;
  onSelectOrUnlockMissile: (id: MissileTypeId) => void;
}

export const MissileTerminalModal: React.FC<MissileTerminalModalProps> = ({
  hud,
  onClose,
  onSelectOrUnlockMissile,
}) => {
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
            <Rocket className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="font-display text-base font-bold tracking-wide text-slate-100">
                Pad-01 Missile Selector Terminal
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span>Target: {hud.targetCoords.label}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tech tabular-nums text-amber-300">
                  Silo Fuel {hud.siloFuelLiters} / {hud.siloFuelCapacity} L
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tech tabular-nums text-emerald-300">
                  Cash ${hud.cash}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <X className="w-4 h-4" />
            <span>Close</span>
          </button>
        </div>

        {/* Missile Grid */}
        <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {MISSILE_SPECS.map((spec) => {
            const isUnlocked = hud.unlockedMissiles.includes(spec.id);
            const isEquipped = hud.selectedMissileId === spec.id;
            const canAfford = hud.cash >= spec.cost;
            const reqFuel = calculateRequiredFuel(
              hud.targetCoords.x,
              hud.targetCoords.z,
              PAD_ORIGIN.x,
              PAD_ORIGIN.z,
              spec,
            );
            const enoughFuel = hud.siloFuelLiters >= reqFuel;

            return (
              <div
                key={spec.id}
                className={`flex flex-col justify-between gap-3 p-4 rounded-lg border transition-colors ${
                  isEquipped
                    ? 'border-sky-400/80 bg-slate-900/95'
                    : 'border-slate-800 bg-slate-950/70'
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
                        ? 'Selected'
                        : isUnlocked
                          ? 'Unlocked'
                          : `$${spec.cost}`}
                    </span>
                  </div>

                  <p className="mt-0.5 text-xs text-slate-400">{spec.subtitle}</p>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono-tech tabular-nums text-slate-300">
                    <span>Blast {spec.blastRadius}m</span>
                    <span className="text-slate-600">·</span>
                    <span>Flight {spec.flightDuration}s</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-emerald-400">+${spec.bountyCash}</span>
                  </div>

                  <div className="mt-2 flex items-center gap-1.5 text-[11px] font-mono-tech tabular-nums">
                    <Fuel
                      className={`w-3.5 h-3.5 ${
                        enoughFuel ? 'text-amber-400' : 'text-red-400'
                      }`}
                    />
                    <span className={enoughFuel ? 'text-slate-300' : 'text-red-300'}>
                      Target Fuel: {reqFuel} L ({spec.fuelMultiplier.toFixed(2)}x)
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isEquipped || (!isUnlocked && !canAfford)}
                  onClick={() => onSelectOrUnlockMissile(spec.id)}
                  className={`flex items-center justify-center gap-1.5 w-full py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isEquipped
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-500/50 cursor-default'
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
                      <span>Selected for Pad-01</span>
                    </>
                  ) : isUnlocked ? (
                    <>
                      <Rocket className="w-3.5 h-3.5" />
                      <span>Select Missile</span>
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
  );
};
