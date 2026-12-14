import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Compass,
  Crosshair,
  DoorClosed,
  DoorOpen,
  HelpCircle,
  KeyRound,
  Rocket,
  RotateCcw,
  Save,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BunkerMarkerState, GameHudState, getMissileSpec } from '../game/types';
import { VirtualJoystick } from './VirtualJoystick';
import { JoystickInput } from '../game/playerController';

interface TacticalHudProps {
  hud: GameHudState;
  isSignedIn: boolean;
  bunkerMarkerHandlerRef: React.MutableRefObject<((marker: BunkerMarkerState) => void) | null>;
  onJoystickChange: (input: JoystickInput) => void;
  onInteract: () => void;
  onOpenMonitor: () => void;
  onTurnKey: () => void;
  onPressRedButton: () => void;
  onJump: () => void;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onOpenAccountSave: () => void;
  onResetPad: () => void;
}

export const TacticalHud: React.FC<TacticalHudProps> = ({
  hud,
  isSignedIn,
  bunkerMarkerHandlerRef,
  onJoystickChange,
  onInteract,
  onOpenMonitor,
  onTurnKey,
  onPressRedButton,
  onJump,
  onToggleMute,
  onOpenSettings,
  onOpenAccountSave,
  onResetPad,
}) => {
  const [showHelp, setShowHelp] = useState(false);

  const markerBoxRef = useRef<HTMLDivElement | null>(null);
  const markerDistRef = useRef<HTMLSpanElement | null>(null);
  const markerStemRef = useRef<HTMLDivElement | null>(null);
  const markerArrowRef = useRef<HTMLDivElement | null>(null);
  const lastDistRef = useRef<number>(-1);

  useEffect(() => {
    bunkerMarkerHandlerRef.current = (m: BunkerMarkerState) => {
      const box = markerBoxRef.current;
      if (!box) return;
      if (!m.visible) {
        box.style.display = 'none';
        return;
      }
      box.style.display = 'flex';
      box.style.transform = m.onScreen
        ? `translate3d(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px, 0) translate(-50%, -100%)`
        : `translate3d(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px, 0) translate(-50%, -50%)`;

      if (lastDistRef.current !== m.distanceMeters && markerDistRef.current) {
        lastDistRef.current = m.distanceMeters;
        markerDistRef.current.textContent = `${m.distanceMeters}m`;
      }

      if (markerStemRef.current) {
        markerStemRef.current.style.display = m.onScreen ? 'flex' : 'none';
      }
      if (markerArrowRef.current) {
        markerArrowRef.current.style.display = m.onScreen ? 'none' : 'flex';
        markerArrowRef.current.style.transform = `rotate(${(m.angleDeg + 90).toFixed(1)}deg)`;
      }
    };

    return () => {
      bunkerMarkerHandlerRef.current = null;
    };
  }, [bunkerMarkerHandlerRef]);

  const showReset =
    hud.missilePhase === 'aftermath' || hud.missilePhase === 'detonating';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
      {/* 3D-Projected Bunker Waypoint Mark with Live Meter Distance */}
      <div
        ref={markerBoxRef}
        style={{ display: 'none' }}
        className="fixed left-0 top-0 z-10 pointer-events-none flex-col items-center select-none will-change-transform"
      >
        <div
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono-tech font-semibold shadow-lg ${
            hud.shockwaveIncoming
              ? 'border-red-400 text-red-100'
              : 'border-emerald-400/75 text-emerald-100'
          }`}
          style={{
            backgroundColor: hud.shockwaveIncoming
              ? 'rgba(127, 29, 29, 0.9)'
              : 'rgba(10, 14, 19, 0.86)',
          }}
        >
          <div ref={markerArrowRef} style={{ display: 'none' }} className="items-center">
            <ArrowUp className="w-3.5 h-3.5 text-amber-300" />
          </div>
          <Shield
            className={`w-3.5 h-3.5 ${
              hud.shockwaveIncoming ? 'text-red-300' : 'text-emerald-400'
            }`}
          />
          <span className="tracking-wide uppercase text-[10px]">Bunker</span>
          <span
            ref={markerDistRef}
            className="tabular-nums text-amber-300 font-bold"
          >
            {hud.distanceToBunker}m
          </span>
        </div>
        <div ref={markerStemRef} className="flex flex-col items-center">
          <div
            className={`w-0.5 h-2.5 ${
              hud.shockwaveIncoming ? 'bg-red-400/80' : 'bg-emerald-400/80'
            }`}
          />
          <div
            className={`w-2 h-2 rotate-45 border-r border-b -mt-1 ${
              hud.shockwaveIncoming
                ? 'border-red-400 bg-red-500/80'
                : 'border-emerald-300 bg-emerald-400/80'
            }`}
          />
        </div>
      </div>

      {/* Top Row: Telemetry (Left) · Compass/Alerts (Center) · Utility Actions (Right) */}
      <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-4">
        <div
          className="px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-lg border border-white/10 pointer-events-auto min-w-0"
          style={{ backgroundColor: 'rgba(10, 14, 19, 0.82)' }}
        >
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-amber-400">
              {hud.playerLocation}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono-tech tabular-nums text-slate-300">
            <span className="text-amber-300">${hud.cash}</span>
            <span className="text-slate-600">·</span>
            <span className="text-emerald-300">U-235 {hud.uraniumKg.toFixed(1)}kg</span>
            <span className="text-slate-600">·</span>
            <span
              className={
                hud.siloFuelLiters >= hud.requiredFuelLiters
                  ? 'text-sky-300'
                  : 'text-red-400'
              }
            >
              Fuel {hud.siloFuelLiters}/{hud.requiredFuelLiters}L
            </span>
            <span className="text-slate-600">·</span>
            <span
              className={
                hud.playerIntegrity < 50 ? 'text-red-400' : 'text-emerald-400'
              }
            >
              Suit {hud.playerIntegrity}%
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Armed: <span className="text-slate-200">{getMissileSpec(hud.selectedMissileId).name}</span>
            {hud.bunkerPassword && (
              <>
                <span className="mx-1.5 text-slate-600">·</span>
                <span>Door PIN {hud.bunkerPassword}</span>
              </>
            )}
          </div>
        </div>

        {/* Top-Center Compass & Active Launch / Shockwave Alert */}
        <div className="order-last w-full md:order-none md:w-auto flex flex-col items-center gap-2">
          <div
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/10 text-xs font-mono-tech text-slate-200"
            style={{ backgroundColor: 'rgba(10, 14, 19, 0.82)' }}
          >
            <Compass className="w-3.5 h-3.5 text-slate-400" />
            <span>HDG {String(hud.headingDeg).padStart(3, '0')}°</span>
            <span className="text-slate-600">|</span>
            <span className="flex items-center gap-1">
              {hud.bunkerDoorOpen ? (
                <DoorOpen className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <DoorClosed className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>{hud.bunkerDoorOpen ? 'Door Open' : 'Door Sealed'}</span>
            </span>
          </div>

          {hud.deskNotice && (
            <div
              className="px-4 py-1.5 rounded-lg border border-amber-400/70 text-xs font-medium text-amber-100"
              style={{ backgroundColor: 'rgba(30, 20, 8, 0.92)' }}
            >
              {hud.deskNotice}
            </div>
          )}

          {hud.missilePhase === 'countdown' && (
            <div
              className="px-4 py-1.5 rounded-lg border border-red-500/70 font-mono-tech text-sm font-bold text-red-300"
              style={{ backgroundColor: 'rgba(69, 10, 10, 0.88)' }}
            >
              LAUNCH IN T-{hud.countdownSeconds.toFixed(1)}s
            </div>
          )}

          {(hud.missilePhase === 'launching' || hud.missilePhase === 'flight') && (
            <div
              className="px-4 py-1.5 rounded-lg border border-amber-500/60 font-mono-tech text-xs font-semibold text-amber-200"
              style={{ backgroundColor: 'rgba(40, 22, 5, 0.88)' }}
            >
              ICBM IN FLIGHT · {Math.round(hud.flightProgress * 100)}% TO TARGET
            </div>
          )}

          {hud.shockwaveIncoming && (
            <div
              className="flex items-center gap-2 px-4 py-1.5 rounded-lg border border-red-500 font-display text-xs font-bold text-white"
              style={{ backgroundColor: 'rgba(153, 27, 27, 0.92)' }}
            >
              {hud.playerProtected ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-emerald-300" />
                  <span>Shockwave Incoming · Sheltered Inside Bunker</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4 text-amber-300" />
                  <span>Nuclear Shockwave Incoming · Seek Bunker Shelter</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Top-Right Compact Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto shrink-0 ml-auto">
          {showReset && (
            <button
              type="button"
              onClick={onResetPad}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border border-amber-500/50 text-xs font-medium text-amber-200 hover:bg-amber-500/20 transition-colors cursor-pointer whitespace-nowrap"
              style={{ backgroundColor: 'rgba(10, 14, 19, 0.86)' }}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reload Missile</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={hud.audioMuted ? 'Unmute Audio' : 'Mute Audio'}
            className="p-2 rounded-lg border border-white/15 text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
            style={{ backgroundColor: 'rgba(10, 14, 19, 0.82)' }}
          >
            {hud.audioMuted ? (
              <VolumeX className="w-4 h-4 text-slate-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-emerald-400" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenAccountSave}
            aria-label={isSignedIn ? 'Save Progress to Account' : 'Sign In to Save Progress'}
            className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              isSignedIn
                ? 'border-emerald-500/40 text-emerald-200 hover:border-emerald-400/70'
                : 'border-white/15 text-slate-200 hover:text-white hover:border-white/30'
            }`}
            style={{ backgroundColor: 'rgba(10, 14, 19, 0.82)' }}
          >
            {isSignedIn ? (
              <Save className="w-4 h-4 text-emerald-400" />
            ) : (
              <UserCheck className="w-4 h-4 text-sky-400" />
            )}
            <span className="hidden sm:inline">
              {isSignedIn ? 'Save' : 'Account'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            title="Settings"
            className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-white/20 text-xs font-medium text-slate-100 hover:text-white hover:border-amber-400/60 transition-colors cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'rgba(10, 14, 19, 0.86)' }}
          >
            <Settings className="w-4 h-4 text-amber-300" />
            <span className="hidden sm:inline">Settings</span>
          </button>

          <button
            type="button"
            onClick={() => setShowHelp((v) => !v)}
            aria-label="Toggle Controls Help"
            className="p-2 rounded-lg border border-white/15 text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
            style={{ backgroundColor: 'rgba(10, 14, 19, 0.82)' }}
          >
            <HelpCircle className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Optional Controls Guide Popover */}
      {showHelp && (
        <div
          className="self-end mt-2 w-72 p-3.5 rounded-lg border border-white/15 text-xs text-slate-300 space-y-1.5 pointer-events-auto"
          style={{ backgroundColor: 'rgba(10, 14, 19, 0.92)' }}
        >
          <p className="font-display font-semibold text-slate-100">
            Controls & Facility Guide
          </p>
          <p>· Bottom-left joystick or WASD to move</p>
          <p>· Drag screen to look around</p>
          <p>· Sell U-235 at the Refinery, pump RP-1 fuel at the Fuel Plant</p>
          <p>· Side of bunker: Missile Selector Terminal [E] picks warhead</p>
          <p>· Bunker Keypad [E]: 1st 4-digit PIN saves to the wall note</p>
          <p>· Inside: Monitor sets target, close it, turn Key, press Red Button</p>
        </div>
      )}

      {/* Center Reticle & Contextual Interact Prompt */}
      {!hud.consoleOpen &&
        !hud.keypadOpen &&
        !hud.generatorOpen &&
        !hud.fuelModalOpen &&
        !hud.missileTerminalOpen &&
        !hud.settingsOpen && (
        <div className="fixed inset-0 pointer-events-none flex flex-col items-center justify-center">
          <div className="w-1.5 h-1.5 rounded-full bg-white/80 shadow" />
          {hud.interactPrompt && (
            <button
              type="button"
              onClick={onInteract}
              className="mt-5 px-4 py-2 rounded-lg border border-amber-400/70 text-xs font-semibold text-amber-100 shadow-lg pointer-events-auto cursor-pointer hover:bg-amber-500/30 transition-colors"
              style={{ backgroundColor: 'rgba(10, 14, 19, 0.88)' }}
            >
              {hud.interactPrompt}
            </button>
          )}
        </div>
      )}

      {/* Bottom Row: Virtual Joystick (Left) & Desk / Touch Action Controls (Right) */}
      <div className="flex items-end justify-between gap-4">
        <VirtualJoystick
          onChange={onJoystickChange}
          disabled={
            hud.consoleOpen ||
            hud.keypadOpen ||
            hud.generatorOpen ||
            hud.fuelModalOpen ||
            hud.missileTerminalOpen ||
            hud.settingsOpen
          }
        />

        <div className="flex flex-col items-end gap-2.5 pointer-events-auto">
          {/* Quick Hardware Controls when standing at Bunker Desk */}
          {hud.atConsoleDesk && !hud.consoleOpen && hud.missilePhase === 'idle' && (
            <div
              className="flex flex-wrap items-center justify-end gap-2 p-2 rounded-xl border border-slate-700/80"
              style={{ backgroundColor: 'rgba(10, 14, 19, 0.88)' }}
            >
              <button
                type="button"
                onClick={onOpenMonitor}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-sky-500/50 bg-sky-950/60 text-xs font-medium text-sky-100 hover:bg-sky-900/70 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Crosshair className="w-3.5 h-3.5 text-sky-400" />
                <span>Target Monitor</span>
              </button>

              <button
                type="button"
                onClick={onTurnKey}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  hud.keyInserted
                    ? 'border-emerald-500/60 bg-emerald-950/70 text-emerald-200'
                    : 'border-red-500 bg-red-950/70 text-red-200 hover:bg-red-900/70'
                }`}
              >
                <KeyRound
                  className="w-3.5 h-3.5"
                  style={{
                    transform: hud.keyInserted ? 'rotate(90deg)' : 'rotate(0deg)',
                    transition: 'transform 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
                <span>{hud.keyInserted ? 'Key Turned' : 'Turn Key'}</span>
              </button>

              <button
                type="button"
                onClick={onPressRedButton}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  hud.keyInserted
                    ? 'border-red-300 bg-red-600 hover:bg-red-500 text-white'
                    : 'border-slate-700 bg-slate-800/90 text-slate-400'
                }`}
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>Red Button</span>
              </button>
            </div>
          )}

          <div className="flex items-center gap-2.5">
            {hud.nearbyInteractable === 'missile_terminal' && (
              <button
                type="button"
                onClick={onInteract}
                className="px-4 py-3 rounded-xl border border-sky-400/80 text-xs font-semibold text-sky-100 hover:bg-sky-500/30 transition-colors cursor-pointer whitespace-nowrap"
                style={{ backgroundColor: 'rgba(12, 74, 110, 0.86)' }}
              >
                Select Missile
              </button>
            )}

            {hud.nearbyInteractable === 'fuel_generator' && (
              <button
                type="button"
                onClick={onInteract}
                className="px-4 py-3 rounded-xl border border-amber-400/80 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 transition-colors cursor-pointer whitespace-nowrap"
                style={{ backgroundColor: 'rgba(120, 53, 15, 0.86)' }}
              >
                Open Fuel Plant
              </button>
            )}

            {hud.nearbyInteractable === 'uranium_generator' && (
              <button
                type="button"
                onClick={onInteract}
                className="px-4 py-3 rounded-xl border border-emerald-400/80 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 transition-colors cursor-pointer whitespace-nowrap"
                style={{ backgroundColor: 'rgba(6, 78, 59, 0.86)' }}
              >
                Open Refinery
              </button>
            )}

            {(hud.nearbyInteractable === 'door_exterior' ||
              hud.nearbyInteractable === 'door_interior') && (
              <button
                type="button"
                onClick={onInteract}
                className="px-4 py-3 rounded-xl border border-amber-400/80 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 transition-colors cursor-pointer whitespace-nowrap"
                style={{ backgroundColor: 'rgba(120, 53, 15, 0.82)' }}
              >
                {hud.bunkerDoorOpen
                  ? 'Close Door'
                  : hud.nearbyInteractable === 'door_exterior'
                    ? 'Enter PIN'
                    : 'Open Door'}
              </button>
            )}

            <button
              type="button"
              onClick={onJump}
              className="w-14 h-14 rounded-full border border-white/20 text-xs font-semibold text-slate-200 hover:border-white/45 active:scale-95 transition-all cursor-pointer"
              style={{ backgroundColor: 'rgba(10, 14, 19, 0.78)' }}
            >
              Jump
            </button>
          </div>
          {hud.settings.showHints && (
            <span className="text-[11px] text-slate-300/75">
              Drag screen to look
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
