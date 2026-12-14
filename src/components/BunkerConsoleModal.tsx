import React, { useEffect, useMemo, useRef } from 'react';
import { Check, Crosshair, X } from 'lucide-react';
import {
  BUNKER_ORIGIN,
  PAD_ORIGIN,
  WATER_LEVEL,
  groundHeightAt,
} from '../game/noise';
import { GameHudState, PRESET_TARGETS, getMissileSpec } from '../game/types';

interface BunkerConsoleModalProps {
  hud: GameHudState;
  onClose: () => void;
  onSelectTarget: (x: number, z: number, label?: string) => void;
}

const MAP_SPAN = 420; // Covers [-210..+210] on X and Z
const MAP_PX = 400;

function worldToMap(wx: number, wz: number): { mx: number; my: number } {
  const mx = ((wx + MAP_SPAN / 2) / MAP_SPAN) * MAP_PX;
  const my = ((wz + MAP_SPAN / 2) / MAP_SPAN) * MAP_PX;
  return { mx, my };
}

function mapToWorld(mx: number, my: number): { wx: number; wz: number } {
  const wx = (mx / MAP_PX) * MAP_SPAN - MAP_SPAN / 2;
  const wz = (my / MAP_PX) * MAP_SPAN - MAP_SPAN / 2;
  return { wx, wz };
}

export const BunkerConsoleModal: React.FC<BunkerConsoleModalProps> = ({
  hud,
  onClose,
  onSelectTarget,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const terrainBackdrop = useMemo(() => {
    const off = document.createElement('canvas');
    off.width = MAP_PX;
    off.height = MAP_PX;
    const ctx = off.getContext('2d')!;
    const img = ctx.createImageData(MAP_PX, MAP_PX);
    const data = img.data;

    for (let py = 0; py < MAP_PX; py++) {
      for (let px = 0; px < MAP_PX; px++) {
        const { wx, wz } = mapToWorld(px, py);
        const h = groundHeightAt(wx, wz);
        const idx = (py * MAP_PX + px) * 4;

        if (h < WATER_LEVEL) {
          const depth = Math.min(1, (WATER_LEVEL - h) / 5);
          data[idx] = Math.round(14 - depth * 6);
          data[idx + 1] = Math.round(52 - depth * 18);
          data[idx + 2] = Math.round(76 - depth * 14);
          data[idx + 3] = 255;
        } else {
          const elev = Math.min(1, Math.max(0, (h - WATER_LEVEL) / 36));
          const contour = Math.abs(((h * 0.45) % 1) - 0.5) < 0.06 ? 18 : 0;
          data[idx] = Math.round(22 + elev * 38 + contour);
          data[idx + 1] = Math.round(44 + elev * 32 + contour);
          data[idx + 2] = Math.round(30 + elev * 22 + contour);
          data[idx + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= MAP_PX; g += MAP_PX / 6) {
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, MAP_PX);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(MAP_PX, g);
      ctx.stroke();
    }

    return off;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, MAP_PX, MAP_PX);
    ctx.drawImage(terrainBackdrop, 0, 0);

    const bunkerPt = worldToMap(BUNKER_ORIGIN.x, BUNKER_ORIGIN.z);
    const padPt = worldToMap(PAD_ORIGIN.x, PAD_ORIGIN.z);
    const playerPt = worldToMap(hud.playerX, hud.playerZ);
    const targetPt = worldToMap(hud.targetCoords.x, hud.targetCoords.z);

    // Minimum safe range exclusion ring around Launch Pad (38m)
    const minRadiusPx = (38 / MAP_SPAN) * MAP_PX;
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(padPt.mx, padPt.my, minRadiusPx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Ballistic trajectory line
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.88)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(padPt.mx, padPt.my);
    ctx.lineTo(targetPt.mx, targetPt.my);
    ctx.stroke();
    ctx.setLineDash([]);

    const activeSpec = getMissileSpec(hud.selectedMissileId);

    // Target Blast Radius Preview (scaled to equipped missile tier)
    const blastPx = (activeSpec.blastRadius / MAP_SPAN) * MAP_PX;
    ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
    ctx.beginPath();
    ctx.arc(targetPt.mx, targetPt.my, blastPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(targetPt.mx, targetPt.my, blastPx, 0, Math.PI * 2);
    ctx.stroke();

    // Target Crosshair
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(targetPt.mx - 10, targetPt.my);
    ctx.lineTo(targetPt.mx + 10, targetPt.my);
    ctx.moveTo(targetPt.mx, targetPt.my - 10);
    ctx.lineTo(targetPt.mx, targetPt.my + 10);
    ctx.stroke();

    // Bunker Marker
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(bunkerPt.mx - 5, bunkerPt.my - 5, 10, 10);
    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText('BUNKER', bunkerPt.mx + 8, bunkerPt.my + 3);

    // Launch Pad Marker
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(padPt.mx, padPt.my, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.fillText('PAD-01', padPt.mx + 8, padPt.my + 3);

    // Player Marker
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(playerPt.mx, playerPt.my, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }, [terrainBackdrop, hud.playerX, hud.playerZ, hud.targetCoords, hud.selectedMissileId]);

  const handleMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (hud.missilePhase !== 'idle') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = MAP_PX / rect.width;
    const scaleY = MAP_PX / rect.height;
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;
    const { wx, wz } = mapToWorld(mx, my);
    onSelectTarget(wx, wz);
  };

  const targetDistFromPad = Math.round(
    Math.hypot(hud.targetCoords.x - PAD_ORIGIN.x, hud.targetCoords.z - PAD_ORIGIN.z),
  );
  const canEdit = hud.missilePhase === 'idle';

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-auto"
      style={{ backgroundColor: 'rgba(5, 8, 12, 0.72)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-700/80 shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'rgba(11, 15, 21, 0.96)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <Crosshair className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-base font-bold tracking-wide text-slate-100">
                Missile Targeting Monitor
              </h2>
              <p className="text-xs text-slate-400">
                Click anywhere on the map to set the impact location, then close the monitor.
              </p>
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

          {/* Map Body */}
        <div className="p-5 flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span className="font-mono-tech text-slate-200">
              Target: {hud.targetCoords.label}
            </span>
            <span className="font-mono-tech tabular-nums text-amber-400">
              {getMissileSpec(hud.selectedMissileId).name} · Range {targetDistFromPad}m
            </span>
          </div>

          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-mono-tech tabular-nums ${
              hud.siloFuelLiters >= hud.requiredFuelLiters
                ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                : 'border-red-500/50 bg-red-950/40 text-red-300'
            }`}
          >
            <span>
              Area Fuel Required: {hud.requiredFuelLiters} L
            </span>
            <span>
              Silo Tank: {hud.siloFuelLiters} L{' '}
              {hud.siloFuelLiters >= hud.requiredFuelLiters
                ? '· Ready'
                : `· Need ${hud.requiredFuelLiters - hud.siloFuelLiters} L more`}
            </span>
          </div>

          <div className="relative rounded-lg overflow-hidden border border-slate-700 bg-slate-950">
            <canvas
              ref={canvasRef}
              width={MAP_PX}
              height={MAP_PX}
              onClick={handleMapClick}
              className="w-full h-auto max-h-[50vh] object-contain block cursor-crosshair"
            />
          </div>

          {/* Preset Locations */}
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_TARGETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={!canEdit}
                onClick={() => onSelectTarget(preset.x, preset.z, preset.name)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  hud.targetCoords.label === preset.name
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 border border-slate-700'
                } disabled:opacity-50`}
              >
                {preset.name}
              </button>
            ))}
          </div>

          {/* Confirm & Close to return to physical 3D Key & Red Button */}
          <button
            type="button"
            onClick={onClose}
            className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-display font-semibold tracking-wide text-sm transition-colors cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Confirm Target & Close Monitor</span>
          </button>
        </div>
      </div>
    </div>
  );
};
