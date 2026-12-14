import React from 'react';
import { User } from 'firebase/auth';
import {
  CloudDownload,
  CloudUpload,
  Gamepad2,
  LogIn,
  LogOut,
  Monitor,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import { GameSettings } from '../game/types';
import { CloudSaveRecord } from '../game/cloudSave';

export type SettingsTab = 'audio' | 'graphics' | 'controls' | 'account';

interface SettingsModalProps {
  activeTab: SettingsTab;
  onChangeTab: (tab: SettingsTab) => void;
  settings: GameSettings;
  audioMuted: boolean;
  progressPercent: number;
  authReady: boolean;
  authUser: User | null;
  cloudSave: CloudSaveRecord | null;
  cloudBusy: boolean;
  authError: string | null;
  onClose: () => void;
  onUpdateSettings: (partial: Partial<GameSettings>) => void;
  onToggleMute: () => void;
  onResetSettings: () => void;
  onResetProgress: () => void;
  onSignInGoogle: () => void;
  onSignOut: () => void;
  onSaveToCloud: () => void;
  onLoadFromCloud: () => void;
  onDeleteCloudSave: () => void;
}

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  label,
  description,
  checked,
  onToggle,
}) => (
  <div className="flex items-center justify-between gap-4 py-2">
    <div className="min-w-0">
      <div className="text-xs font-medium text-slate-200">{label}</div>
      <div className="text-[11px] text-slate-400">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className={`relative w-11 h-6 rounded-md border transition-colors cursor-pointer shrink-0 ${
        checked
          ? 'bg-emerald-600 border-emerald-400/70'
          : 'bg-slate-800 border-slate-700'
      }`}
    >
      <span
        className={`block w-4 h-4 rounded-sm bg-white transition-transform duration-150 ${
          checked ? 'translate-x-[22px]' : 'translate-x-1'
        }`}
      />
    </button>
  </div>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  activeTab,
  onChangeTab,
  settings,
  audioMuted,
  progressPercent,
  authReady,
  authUser,
  cloudSave,
  cloudBusy,
  authError,
  onClose,
  onUpdateSettings,
  onToggleMute,
  onResetSettings,
  onResetProgress,
  onSignInGoogle,
  onSignOut,
  onSaveToCloud,
  onLoadFromCloud,
  onDeleteCloudSave,
}) => {
  const tabs: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'audio', label: 'Audio', icon: <Volume2 className="w-3.5 h-3.5" /> },
    { id: 'graphics', label: 'Graphics', icon: <Monitor className="w-3.5 h-3.5" /> },
    { id: 'controls', label: 'Controls & Other', icon: <Gamepad2 className="w-3.5 h-3.5" /> },
    { id: 'account', label: 'Account', icon: <UserCheck className="w-3.5 h-3.5" /> },
  ];

  const graphicsPreset =
    !settings.shadowsEnabled && !settings.showGrass && settings.resolutionScale <= 1.0
      ? 'low'
      : settings.shadowsEnabled && settings.showGrass && settings.resolutionScale >= 1.25
        ? 'high'
        : 'medium';

  const applyQualityPreset = (preset: 'low' | 'medium' | 'high') => {
    if (preset === 'low') {
      onUpdateSettings({
        shadowsEnabled: false,
        showGrass: false,
        resolutionScale: 0.9,
      });
    } else if (preset === 'medium') {
      onUpdateSettings({
        shadowsEnabled: true,
        showGrass: false,
        resolutionScale: 1.0,
      });
    } else {
      onUpdateSettings({
        shadowsEnabled: true,
        showGrass: true,
        resolutionScale: 1.35,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-auto"
      style={{ backgroundColor: 'rgba(5, 8, 12, 0.74)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl border border-slate-700/80 shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'rgba(11, 15, 21, 0.96)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <SlidersHorizontal className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="font-display text-base font-bold tracking-wide text-slate-100">
                Settings & Account
              </h2>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span>Customize audio, graphics, controls, and cloud saves</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tech tabular-nums text-amber-300">
                  {progressPercent}%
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

        {/* Category Tabs */}
        <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-slate-800 bg-slate-950/60 overflow-x-auto">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-sky-600/25 text-sky-200 border border-sky-500/50'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 border border-transparent'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="p-5 overflow-y-auto flex flex-col gap-4">
          {activeTab === 'audio' && (
            <section className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-medium">Master Volume</span>
                  <span className="font-mono-tech tabular-nums text-emerald-300">
                    {Math.round(settings.masterVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.masterVolume}
                  onChange={(e) =>
                    onUpdateSettings({ masterVolume: Number(e.target.value) })
                  }
                  className="w-full accent-emerald-500 cursor-pointer"
                />
              </label>

              <ToggleRow
                label="Mute All Audio"
                description="Silence all game sound effects and alerts"
                checked={audioMuted}
                onToggle={onToggleMute}
              />

              <ToggleRow
                label="Launch Sirens & Klaxons"
                description="Play warning sirens during launch countdown and ignition"
                checked={settings.sirensEnabled}
                onToggle={() =>
                  onUpdateSettings({ sirensEnabled: !settings.sirensEnabled })
                }
              />

              <ToggleRow
                label="Ambient Wind & Environment"
                description="Play outdoor valley wind and indoor bunker attenuation"
                checked={settings.ambientAudio}
                onToggle={() =>
                  onUpdateSettings({ ambientAudio: !settings.ambientAudio })
                }
              />
            </section>
          )}

          {activeTab === 'graphics' && (
            <section className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-200">
                  Quality Preset
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(['low', 'medium', 'high'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => applyQualityPreset(preset)}
                      className={`py-2 px-3 rounded-lg border text-xs font-semibold capitalize transition-colors cursor-pointer whitespace-nowrap ${
                        graphicsPreset === preset
                          ? 'border-sky-400/70 bg-sky-600/20 text-sky-200'
                          : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-medium">Render Resolution Scale</span>
                  <span className="font-mono-tech tabular-nums text-amber-300">
                    {settings.resolutionScale.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.5}
                  step={0.05}
                  value={settings.resolutionScale}
                  onChange={(e) =>
                    onUpdateSettings({ resolutionScale: Number(e.target.value) })
                  }
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-medium">Brightness / Exposure</span>
                  <span className="font-mono-tech tabular-nums text-amber-300">
                    {settings.exposure.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.45}
                  step={0.02}
                  value={settings.exposure}
                  onChange={(e) =>
                    onUpdateSettings({ exposure: Number(e.target.value) })
                  }
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </label>

              <ToggleRow
                label="Dynamic Sun Shadows"
                description="Render real-time directional shadows across the valley"
                checked={settings.shadowsEnabled}
                onToggle={() =>
                  onUpdateSettings({ shadowsEnabled: !settings.shadowsEnabled })
                }
              />

              <ToggleRow
                label="Grass Foliage Detail"
                description="Disable for extra frame rate on low-power devices"
                checked={settings.showGrass}
                onToggle={() =>
                  onUpdateSettings({ showGrass: !settings.showGrass })
                }
              />
            </section>
          )}

          {activeTab === 'controls' && (
            <section className="flex flex-col gap-3.5">
              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-medium">Look Sensitivity</span>
                  <span className="font-mono-tech tabular-nums text-sky-300">
                    {settings.lookSensitivity.toFixed(1)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.5}
                  step={0.1}
                  value={settings.lookSensitivity}
                  onChange={(e) =>
                    onUpdateSettings({ lookSensitivity: Number(e.target.value) })
                  }
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-medium">Field of View</span>
                  <span className="font-mono-tech tabular-nums text-sky-300">
                    {settings.fov}°
                  </span>
                </div>
                <input
                  type="range"
                  min={55}
                  max={95}
                  step={1}
                  value={settings.fov}
                  onChange={(e) =>
                    onUpdateSettings({ fov: Number(e.target.value) })
                  }
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </label>

              <ToggleRow
                label="Invert Look Y-Axis"
                description="Flip vertical camera pitch when dragging or moving mouse"
                checked={settings.invertY}
                onToggle={() => onUpdateSettings({ invertY: !settings.invertY })}
              />

              <ToggleRow
                label="Walking Head Bob"
                description="Subtle camera motion while walking or sprinting"
                checked={settings.headBob}
                onToggle={() => onUpdateSettings({ headBob: !settings.headBob })}
              />

              <ToggleRow
                label="Show Control Hints"
                description="Display subtle camera and interaction tips on the HUD"
                checked={settings.showHints}
                onToggle={() =>
                  onUpdateSettings({ showHints: !settings.showHints })
                }
              />

              <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={onResetSettings}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Settings</span>
                </button>

                <button
                  type="button"
                  onClick={onResetProgress}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-500/50 bg-red-950/50 hover:bg-red-900/60 text-xs font-semibold text-red-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Reset Run to 0%</span>
                </button>
              </div>
            </section>
          )}

          {activeTab === 'account' && (
            <section className="flex flex-col gap-4">
              <div className="p-4 rounded-lg border border-slate-800 bg-slate-950/60">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-100">
                      {authUser
                        ? authUser.displayName || 'Signed-In Operator'
                        : 'Account Required to Save Progress'}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {authUser
                        ? authUser.email
                        : 'Every launch starts at 0%. Log in with Google to save your facility progress and load it across sessions.'}
                    </p>
                  </div>
                  {authUser && (
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={onSignOut}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  )}
                </div>

                {authError && (
                  <p className="mt-2.5 text-xs text-red-400">{authError}</p>
                )}

                {!authReady ? (
                  <p className="mt-3 text-xs text-slate-400">
                    Checking account session...
                  </p>
                ) : !authUser ? (
                  <button
                    type="button"
                    disabled={cloudBusy}
                    onClick={onSignInGoogle}
                    className="mt-4 flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>
                      {cloudBusy ? 'Signing In...' : 'Sign in with Google to Save'}
                    </span>
                  </button>
                ) : (
                  <div className="mt-4 flex flex-col gap-3">
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={onSaveToCloud}
                      className="flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <CloudUpload className="w-4 h-4" />
                      <span>
                        {cloudBusy
                          ? 'Syncing...'
                          : `Save Current Progress (${progressPercent}%)`}
                      </span>
                    </button>

                    {cloudSave ? (
                      <div className="pt-3 border-t border-slate-800 flex flex-col gap-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-200">
                            Saved Account Progress
                          </span>
                          <span className="font-mono-tech tabular-nums text-amber-300">
                            {cloudSave.progressPercent}% · ${cloudSave.cash} · {cloudSave.blastCount} Strikes
                          </span>
                        </div>
                        {cloudSave.updatedAtMs && (
                          <p className="text-[11px] text-slate-400">
                            Last saved {new Date(cloudSave.updatedAtMs).toLocaleString()}
                          </p>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={cloudBusy}
                            onClick={onLoadFromCloud}
                            className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-sky-500/50 bg-sky-950/40 hover:bg-sky-900/50 text-sky-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <CloudDownload className="w-3.5 h-3.5" />
                            <span>Load Saved Progress</span>
                          </button>

                          <button
                            type="button"
                            disabled={cloudBusy}
                            onClick={onDeleteCloudSave}
                            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-red-500/40 bg-red-950/40 hover:bg-red-900/50 text-red-200 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">
                        No saved progress on your account yet. Save anytime while playing.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
