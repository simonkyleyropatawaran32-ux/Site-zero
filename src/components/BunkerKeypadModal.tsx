import React, { useCallback, useEffect, useState } from 'react';
import { Delete, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { soundEngine } from '../game/audio';

interface BunkerKeypadModalProps {
  passwordSet: boolean;
  onClose: () => void;
  onSubmitCode: (code: string) => {
    ok: boolean;
    isNewPin: boolean;
    message: string;
  };
}

export const BunkerKeypadModal: React.FC<BunkerKeypadModalProps> = ({
  passwordSet,
  onClose,
  onSubmitCode,
}) => {
  const [digits, setDigits] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleDigit = useCallback((d: string) => {
    soundEngine.init();
    soundEngine.playKeypadBeep(880 + Number(d) * 35, 0.05);
    setErrorMsg(null);
    setDigits((prev) => (prev.length < 4 ? prev + d : prev));
  }, []);

  const handleBackspace = useCallback(() => {
    soundEngine.init();
    soundEngine.playKeypadBeep(540, 0.05);
    setErrorMsg(null);
    setDigits((prev) => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    soundEngine.init();
    soundEngine.playKeypadBeep(480, 0.06);
    setErrorMsg(null);
    setDigits('');
  }, []);

  const handleSubmit = useCallback(
    (codeOverride?: string) => {
      const code = codeOverride ?? digits;
      const res = onSubmitCode(code);
      if (!res.ok) {
        setErrorMsg(res.message);
        setDigits('');
      }
    },
    [digits, onSubmitCode],
  );

  // Auto-submit once 4 digits are typed or support keyboard entry
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleSubmit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleDigit, handleBackspace, handleSubmit]);

  const keypadRows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
  ];

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-auto"
      style={{ backgroundColor: 'rgba(5, 8, 12, 0.74)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-xl border border-slate-700/80 shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'rgba(11, 15, 21, 0.96)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-amber-400" />
            <h2 className="font-display text-base font-bold tracking-wide text-slate-100">
              Bunker Security Keypad
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Close</span>
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <p className="text-xs leading-relaxed text-slate-300">
            {passwordSet
              ? 'Enter your 4-digit bunker code to unlock the blast door. Check the yellow note beside the keypad if you forgot it.'
              : 'No password set yet. The first 4-digit code you enter becomes your permanent bunker password and will be written on the note beside the keypad.'}
          </p>

          {/* 4-Digit LED Readout */}
          <div
            className="grid grid-cols-4 gap-2.5 p-3 rounded-lg border border-slate-700"
            style={{ backgroundColor: 'rgba(6, 12, 16, 0.95)' }}
          >
            {[0, 1, 2, 3].map((idx) => {
              const char = digits[idx] ?? '';
              return (
                <div
                  key={idx}
                  className={`h-12 rounded-md border flex items-center justify-center font-mono-tech text-2xl font-bold tabular-nums ${
                    char
                      ? 'border-emerald-500/60 text-emerald-300 bg-emerald-950/30'
                      : 'border-slate-800 text-slate-600 bg-slate-900/50'
                  }`}
                >
                  {char || '·'}
                </div>
              );
            })}
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-red-400 text-center">
              {errorMsg}
            </p>
          )}

          {/* Tactile 3x4 Number Grid */}
          <div className="grid grid-cols-3 gap-2">
            {keypadRows.flat().map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleDigit(d)}
                className="h-12 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 active:scale-95 text-slate-100 font-mono-tech text-lg font-semibold transition-all cursor-pointer"
              >
                {d}
              </button>
            ))}

            <button
              type="button"
              onClick={handleClear}
              className="h-12 rounded-lg border border-slate-700 bg-slate-900/90 hover:bg-slate-800 text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
            >
              Clear
            </button>

            <button
              type="button"
              onClick={() => handleDigit('0')}
              className="h-12 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 active:scale-95 text-slate-100 font-mono-tech text-lg font-semibold transition-all cursor-pointer"
            >
              0
            </button>

            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Backspace"
              className="h-12 rounded-lg border border-slate-700 bg-slate-900/90 hover:bg-slate-800 text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
            >
              <Delete className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={digits.length !== 4}
            onClick={() => handleSubmit()}
            className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-display font-semibold tracking-wide text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            {passwordSet ? (
              <ShieldCheck className="w-4 h-4" />
            ) : (
              <KeyRound className="w-4 h-4" />
            )}
            <span>
              {passwordSet ? 'Unlock Blast Door' : 'Set Password & Open Door'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
