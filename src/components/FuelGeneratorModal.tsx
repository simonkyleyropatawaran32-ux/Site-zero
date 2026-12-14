import React from 'react';
import {
  ArrowRight,
  ArrowUpCircle,
  DollarSign,
  Fuel,
  X,
} from 'lucide-react';
import { GameHudState, getMissileSpec } from '../game/types';

interface FuelGeneratorModalProps {
  hud: GameHudState;
  onClose: () => void;
  onPumpToSilo: () => void;
  onBuyFuel: () => void;
  onUpgradeFuelGen: () => void;
}

export const FuelGeneratorModal: React.FC<FuelGeneratorModalProps> = ({
  hud,
  onClose,
  onPumpToSilo,
  onBuyFuel,
  onUpgradeFuelGen,
}) => {
  const bufferPct = Math.min(
    100,
    Math.round((hud.fuelBufferLiters / Math.max(1, hud.fuelBufferCapacity)) * 100),
  );
  const siloPct = Math.min(
    100,
    Math.round((hud.siloFuelLiters / Math.max(1, hud.siloFuelCapacity)) * 100),
  );
  const siloSpace = Math.max(0, hud.siloFuelCapacity - hud.siloFuelLiters);
  const canPump = hud.fuelBufferLiters >= 0.5 && siloSpace >= 0.5;
  const buyLiters = Math.min(45, Math.floor(siloSpace));
  const canBuy = buyLiters >= 1 && hud.cash >= buyLiters;
  const maxLevel = hud.fuelGenLevel >= 6;
  const canUpgrade = !maxLevel && hud.cash >= hud.fuelGenUpgradeCost;
  const fuelShortfall = Math.max(0, hud.requiredFuelLiters - hud.siloFuelLiters);
  const activeSpec = getMissileSpec(hud.selectedMissileId);

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-auto"
      style={{ backgroundColor: 'rgba(5, 8, 12, 0.74)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-700/80 shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'rgba(11, 15, 21, 0.96)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <Fuel className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-base font-bold tracking-wide text-slate-100">
                RP-1 Propellant Fuel Generator
              </h2>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span>Level {hud.fuelGenLevel} Synthesizer</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tech tabular-nums text-amber-400">
                  +{hud.fuelGenRate} L/s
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

        {/* Body */}
        <div className="p-5 flex flex-col gap-4">
          {/* Generator Reserve Tank */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">
                Generator Reserve Tank
              </span>
              <span className="font-mono-tech tabular-nums text-amber-300">
                {hud.fuelBufferLiters.toFixed(1)} / {hud.fuelBufferCapacity} L ({bufferPct}%)
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all duration-150"
                style={{ width: `${bufferPct}%` }}
              />
            </div>
          </div>

          {/* Pad-01 Silo Tank */}
          <div className="flex flex-col gap-1.5 pb-3 border-b border-slate-800">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">
                Launch Pad-01 Silo Fuel Tank
              </span>
              <span className="font-mono-tech tabular-nums text-sky-300">
                {hud.siloFuelLiters} / {hud.siloFuelCapacity} L ({siloPct}%)
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
              <div
                className="h-full bg-sky-500 transition-all duration-150"
                style={{ width: `${siloPct}%` }}
              />
            </div>

            <div className="mt-1 flex items-center justify-between text-xs font-mono-tech tabular-nums">
              <span className="text-slate-400">
                {activeSpec.name} → {hud.targetCoords.label}
              </span>
              <span
                className={
                  fuelShortfall > 0 ? 'text-red-400 font-semibold' : 'text-emerald-400 font-semibold'
                }
              >
                {fuelShortfall > 0
                  ? `Needs ${hud.requiredFuelLiters} L (${fuelShortfall} L short)`
                  : `Ready (${hud.requiredFuelLiters} L required)`}
              </span>
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={!canPump}
              onClick={onPumpToSilo}
              className="flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowRight className="w-4 h-4" />
              <span>
                Pump Reserve Fuel to Silo (+
                {Math.min(Math.round(hud.fuelBufferLiters), Math.floor(siloSpace))} L)
              </span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!canBuy}
                onClick={onBuyFuel}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-emerald-500/50 bg-emerald-950/40 hover:bg-emerald-900/50 disabled:border-slate-800 disabled:bg-slate-900 disabled:text-slate-500 text-emerald-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <DollarSign className="w-4 h-4" />
                <span>
                  {buyLiters > 0
                    ? `Buy +${buyLiters} L ($${buyLiters})`
                    : 'Silo Tank Full'}
                </span>
              </button>

              <button
                type="button"
                disabled={!canUpgrade}
                onClick={onUpgradeFuelGen}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-amber-500/50 bg-amber-950/40 hover:bg-amber-900/50 disabled:border-slate-800 disabled:bg-slate-900 disabled:text-slate-500 text-amber-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowUpCircle className="w-4 h-4" />
                <span>
                  {maxLevel
                    ? 'Fuel Plant Maxed'
                    : `Upgrade Plant ($${hud.fuelGenUpgradeCost})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
