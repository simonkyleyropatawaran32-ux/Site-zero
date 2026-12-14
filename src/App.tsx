/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import {
  CloudSaveRecord,
  deleteCloudSave,
  ensureUserProfile,
  fetchCloudSave,
  saveFacilityProgress,
} from './game/cloudSave';
import { GameEngine } from './game/GameEngine';
import {
  BunkerMarkerState,
  DEFAULT_SETTINGS,
  GameHudState,
  PRESET_TARGETS,
} from './game/types';
import { JoystickInput } from './game/playerController';
import { TacticalHud } from './components/TacticalHud';
import { BunkerConsoleModal } from './components/BunkerConsoleModal';
import { BunkerKeypadModal } from './components/BunkerKeypadModal';
import { UraniumGeneratorModal } from './components/UraniumGeneratorModal';
import { MissileTerminalModal } from './components/MissileTerminalModal';
import { FuelGeneratorModal } from './components/FuelGeneratorModal';
import { SettingsModal, SettingsTab } from './components/SettingsModal';

const INITIAL_HUD: GameHudState = {
  playerLocation: 'Outdoor Valley',
  playerX: -4,
  playerZ: 28,
  bunkerDoorOpen: false,
  bunkerDoorProgress: 0,
  bunkerPasswordSet: false,
  bunkerPassword: null,
  keypadOpen: false,
  generatorOpen: false,
  fuelModalOpen: false,
  missileTerminalOpen: false,
  settingsOpen: false,
  settings: { ...DEFAULT_SETTINGS },
  progressPercent: 0,
  cash: 0,
  uraniumKg: 0,
  uraniumCapacity: 80,
  uraniumRate: 2.5,
  uraniumPricePerKg: 12,
  generatorLevel: 1,
  generatorUpgradeCost: 250,
  siloFuelLiters: 0,
  siloFuelCapacity: 350,
  requiredFuelLiters: 92,
  fuelBufferLiters: 0,
  fuelBufferCapacity: 120,
  fuelGenRate: 2.2,
  fuelGenLevel: 1,
  fuelGenUpgradeCost: 200,
  unlockedMissiles: ['fission_mk1'],
  selectedMissileId: 'fission_mk1',
  missilePhase: 'idle',
  countdownSeconds: 10,
  flightProgress: 0,
  keyInserted: false,
  gantryRetracted: false,
  warheadArmed: false,
  targetCoords: {
    x: PRESET_TARGETS[0].x,
    y: 14,
    z: PRESET_TARGETS[0].z,
    label: PRESET_TARGETS[0].name,
  },
  nearbyInteractable: null,
  interactPrompt: null,
  atConsoleDesk: false,
  deskNotice: null,
  distanceToBunker: 16,
  distanceToPad: 62,
  radiationLevel: 0.12,
  shockwaveIncoming: false,
  playerProtected: false,
  playerIntegrity: 100,
  consoleOpen: false,
  audioMuted: false,
  headingDeg: 0,
  isPointerLocked: false,
  hasInteractedOnce: false,
  blastCount: 0,
  lastBlastDistance: null,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const lookPointerRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);

  const [hud, setHud] = useState<GameHudState>(INITIAL_HUD);
  const [contextLost, setContextLost] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('audio');

  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [cloudSave, setCloudSave] = useState<CloudSaveRecord | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const bunkerMarkerHandlerRef = useRef<((marker: BunkerMarkerState) => void) | null>(
    null,
  );

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const engine = new GameEngine(
      mountEl,
      (nextState) => setHud(nextState),
      (lost) => setContextLost(lost),
      (marker) => bunkerMarkerHandlerRef.current?.(marker),
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Auth Readiness Gate & one-time cloud save lookup (never overwrites 0% startup progress automatically)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setAuthUser(nextUser);
      setAuthReady(true);
      setAuthError(null);
      if (!nextUser) {
        setCloudSave(null);
        return;
      }
      try {
        await ensureUserProfile(nextUser);
        const existingSave = await fetchCloudSave(nextUser.uid);
        setCloudSave(existingSave);
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Unable to sync account status.',
        );
      }
    });
    return unsubscribe;
  }, []);

  const handleJoystickChange = useCallback((input: JoystickInput) => {
    engineRef.current?.setJoystick(input);
  }, []);

  const handleInteract = useCallback(() => {
    engineRef.current?.triggerNearbyInteract();
  }, []);

  const handleJump = useCallback(() => {
    engineRef.current?.jump();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleResetPad = useCallback(() => {
    engineRef.current?.resetMissilePad();
  }, []);

  const handleOpenSettings = useCallback(() => {
    engineRef.current?.openSettings();
  }, []);

  const handleSignInGoogle = useCallback(async () => {
    setCloudBusy(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await ensureUserProfile(cred.user);
      const existing = await fetchCloudSave(cred.user.uid);
      setCloudSave(existing);
      engineRef.current?.notifyUser(
        `Signed in as ${cred.user.displayName || 'Operator'}`,
      );
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked.',
      );
    } finally {
      setCloudBusy(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setCloudBusy(true);
    setAuthError(null);
    try {
      await signOut(auth);
      setCloudSave(null);
      engineRef.current?.notifyUser('Signed out · Progress will not be saved');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-out failed.');
    } finally {
      setCloudBusy(false);
    }
  }, []);

  const handleSaveToCloud = useCallback(async () => {
    if (!authUser) {
      setSettingsTab('account');
      engineRef.current?.openSettings();
      return;
    }
    const engine = engineRef.current;
    if (!engine) return;

    setCloudBusy(true);
    setAuthError(null);
    try {
      const snapshot = engine.getFacilitySaveSnapshot();
      const saved = await saveFacilityProgress(authUser, snapshot);
      setCloudSave(saved);
      engine.notifyUser(
        `Saved ${saved.progressPercent}% progress ($${saved.cash}) to account`,
      );
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Failed to save progress.',
      );
    } finally {
      setCloudBusy(false);
    }
  }, [authUser]);

  const handleLoadFromCloud = useCallback(() => {
    if (!authUser || !cloudSave) return;
    engineRef.current?.loadCloudSaveSnapshot(cloudSave);
  }, [authUser, cloudSave]);

  const handleDeleteCloudSave = useCallback(async () => {
    if (!authUser) return;
    setCloudBusy(true);
    setAuthError(null);
    try {
      await deleteCloudSave(authUser.uid);
      setCloudSave(null);
      engineRef.current?.notifyUser('Deleted saved cloud progress');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Failed to delete saved progress.',
      );
    } finally {
      setCloudBusy(false);
    }
  }, [authUser]);

  const handleOpenAccountSave = useCallback(() => {
    if (authUser) {
      void handleSaveToCloud();
    } else {
      setSettingsTab('account');
      engineRef.current?.openSettings();
    }
  }, [authUser, handleSaveToCloud]);

  const modalOpenRef = useRef(false);
  modalOpenRef.current =
    hud.consoleOpen ||
    hud.keypadOpen ||
    hud.generatorOpen ||
    hud.fuelModalOpen ||
    hud.missileTerminalOpen ||
    hud.settingsOpen;

  useEffect(() => {
    const onWindowPointerMove = (e: PointerEvent) => {
      if (modalOpenRef.current) return;
      if (document.pointerLockElement) {
        engineRef.current?.addLookDelta(e.movementX, e.movementY);
        return;
      }
      const lp = lookPointerRef.current;
      if (lp && lp.id === e.pointerId) {
        const dx = e.clientX - lp.lastX;
        const dy = e.clientY - lp.lastY;
        if (!lp.moved && Math.hypot(e.clientX - lp.startX, e.clientY - lp.startY) > 6) {
          lp.moved = true;
        }
        lp.lastX = e.clientX;
        lp.lastY = e.clientY;
        engineRef.current?.addLookDelta(dx, dy);
      }
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      const lp = lookPointerRef.current;
      if (lp && lp.id === e.pointerId) {
        const wasTap = !lp.moved && !modalOpenRef.current;
        lookPointerRef.current = null;
        const mountEl = canvasMountRef.current;
        try {
          if (
            mountEl &&
            typeof mountEl.hasPointerCapture === 'function' &&
            mountEl.hasPointerCapture(e.pointerId)
          ) {
            mountEl.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore
        }
        if (wasTap && e.type === 'pointerup') {
          engineRef.current?.handleCanvasClick(e.clientX, e.clientY);
        }
      }
    };

    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);

    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    };
  }, []);

  // Drag-to-look + Pointer Lock mouse-look on viewport
  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (modalOpenRef.current) return;
    lookPointerRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
    try {
      if (typeof e.currentTarget.setPointerCapture === 'function') {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    } catch {
      // Fallback window listeners handle drag look if pointer capture is unavailable
    }
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950">
      {/* Dedicated WebGL Mount Container */}
      <div
        ref={canvasMountRef}
        onPointerDown={handleViewportPointerDown}
        onDoubleClick={() => engineRef.current?.requestPointerLock()}
        className="absolute inset-0 w-full h-full cursor-crosshair"
      />

      {/* WebGL Context Lost Graceful Overlay */}
      {contextLost && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6 text-center"
          style={{ backgroundColor: 'rgba(9, 13, 18, 0.94)' }}
        >
          <p className="font-display text-lg font-bold text-slate-100">
            Graphics Context Interrupted
          </p>
          <p className="mt-1 text-sm text-slate-400">
            Restoring 3D rendering surface...
          </p>
        </div>
      )}

      {/* Tactical HUD Overlay */}
      <TacticalHud
        hud={hud}
        isSignedIn={Boolean(authUser)}
        bunkerMarkerHandlerRef={bunkerMarkerHandlerRef}
        onJoystickChange={handleJoystickChange}
        onInteract={handleInteract}
        onOpenMonitor={() => engineRef.current?.openConsole()}
        onTurnKey={() => engineRef.current?.insertLaunchKey()}
        onPressRedButton={() => engineRef.current?.pressRedLaunchButton()}
        onJump={handleJump}
        onToggleMute={handleToggleMute}
        onOpenSettings={handleOpenSettings}
        onOpenAccountSave={handleOpenAccountSave}
        onResetPad={handleResetPad}
      />

      {/* Interactive Bunker Target Location Monitor UI */}
      {hud.consoleOpen && (
        <BunkerConsoleModal
          hud={hud}
          onClose={() => engineRef.current?.closeConsole()}
          onSelectTarget={(x, z, label) =>
            engineRef.current?.setTargetPoint(x, z, label)
          }
        />
      )}

      {/* Exterior 4-Digit Bunker Keypad UI */}
      {hud.keypadOpen && (
        <BunkerKeypadModal
          passwordSet={hud.bunkerPasswordSet}
          onClose={() => engineRef.current?.closeKeypad()}
          onSubmitCode={(code) =>
            engineRef.current
              ? engineRef.current.submitKeypadCode(code)
              : { ok: false, isNewPin: false, message: 'Engine unavailable.' }
          }
        />
      )}

      {/* Exterior Uranium Generator & Missile Arsenal Shop UI */}
      {hud.generatorOpen && (
        <UraniumGeneratorModal
          hud={hud}
          onClose={() => engineRef.current?.closeGenerator()}
          onSellUranium={() => engineRef.current?.sellUranium()}
          onUpgradeGenerator={() => engineRef.current?.upgradeGenerator()}
          onSelectOrUnlockMissile={(id) =>
            engineRef.current?.unlockOrSelectMissile(id)
          }
        />
      )}

      {/* Bunker-Side Missile Type Selector Terminal UI */}
      {hud.missileTerminalOpen && (
        <MissileTerminalModal
          hud={hud}
          onClose={() => engineRef.current?.closeMissileTerminal()}
          onSelectOrUnlockMissile={(id) =>
            engineRef.current?.unlockOrSelectMissile(id)
          }
        />
      )}

      {/* Exterior RP-1 Fuel Generator & Silo Refuel UI */}
      {hud.fuelModalOpen && (
        <FuelGeneratorModal
          hud={hud}
          onClose={() => engineRef.current?.closeFuelModal()}
          onPumpToSilo={() => engineRef.current?.transferFuelToSilo()}
          onBuyFuel={() => engineRef.current?.buyEmergencyFuel()}
          onUpgradeFuelGen={() => engineRef.current?.upgradeFuelGenerator()}
        />
      )}

      {/* Settings & Account Cloud Save Modal */}
      {hud.settingsOpen && (
        <SettingsModal
          activeTab={settingsTab}
          onChangeTab={setSettingsTab}
          settings={hud.settings}
          audioMuted={hud.audioMuted}
          progressPercent={hud.progressPercent}
          authReady={authReady}
          authUser={authUser}
          cloudSave={cloudSave}
          cloudBusy={cloudBusy}
          authError={authError}
          onClose={() => engineRef.current?.closeSettings()}
          onUpdateSettings={(partial) => engineRef.current?.updateSettings(partial)}
          onToggleMute={handleToggleMute}
          onResetSettings={() => engineRef.current?.resetSettings()}
          onResetProgress={() => engineRef.current?.resetAllProgress()}
          onSignInGoogle={() => void handleSignInGoogle()}
          onSignOut={() => void handleSignOut()}
          onSaveToCloud={() => void handleSaveToCloud()}
          onLoadFromCloud={handleLoadFromCloud}
          onDeleteCloudSave={() => void handleDeleteCloudSave()}
        />
      )}
    </div>
  );
}
