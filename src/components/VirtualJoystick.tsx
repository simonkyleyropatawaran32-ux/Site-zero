import React, { useCallback, useEffect, useRef, useState } from 'react';
import { JoystickInput } from '../game/playerController';

interface VirtualJoystickProps {
  onChange: (input: JoystickInput) => void;
  disabled?: boolean;
}

const OUTER_RADIUS = 56;
const KNOB_RADIUS = 23;
const MAX_TRAVEL = OUTER_RADIUS - KNOB_RADIUS * 0.45;

export const VirtualJoystick: React.FC<VirtualJoystickProps> = ({
  onChange,
  disabled = false,
}) => {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [isActive, setIsActive] = useState(false);
  const [isSprinting, setIsSprinting] = useState(false);

  const updateFromClientPos = useCallback((clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > MAX_TRAVEL) {
      dx = (dx / dist) * MAX_TRAVEL;
      dy = (dy / dist) * MAX_TRAVEL;
    }

    const normX = dx / MAX_TRAVEL;
    const normY = -dy / MAX_TRAVEL; // Up on screen = +Y forward
    const mag = Math.hypot(normX, normY);
    const sprint = mag > 0.86;

    setKnobOffset({ x: dx, y: dy });
    setIsSprinting(sprint);
    onChangeRef.current({ x: normX, y: normY, sprint });
  }, []);

  const resetStick = useCallback(() => {
    activePointerId.current = null;
    setIsActive(false);
    setIsSprinting(false);
    setKnobOffset({ x: 0, y: 0 });
    onChangeRef.current({ x: 0, y: 0, sprint: false });
  }, []);

  useEffect(() => {
    if (!isActive) return;

    const onWindowPointerMove = (e: PointerEvent) => {
      if (disabled || activePointerId.current !== e.pointerId) return;
      updateFromClientPos(e.clientX, e.clientY);
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      if (activePointerId.current !== e.pointerId) return;
      resetStick();
    };

    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);

    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    };
  }, [disabled, isActive, resetStick, updateFromClientPos]);

  useEffect(() => {
    if (disabled && activePointerId.current !== null) {
      resetStick();
    }
  }, [disabled, resetStick]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.stopPropagation();
    try {
      if (typeof e.currentTarget.setPointerCapture === 'function') {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    } catch {
      // Fallback window listeners handle tracking if pointer capture is unavailable
    }
    activePointerId.current = e.pointerId;
    setIsActive(true);
    updateFromClientPos(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || activePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateFromClientPos(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.stopPropagation();
    try {
      if (
        typeof e.currentTarget.hasPointerCapture === 'function' &&
        e.currentTarget.hasPointerCapture(e.pointerId)
      ) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if already released
    }
    resetStick();
  };

  return (
    <div className="flex flex-col items-center gap-1.5 pointer-events-auto">
      <div
        ref={baseRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        role="application"
        aria-label="Movement Joystick"
        className="relative flex items-center justify-center rounded-full border cursor-grab active:cursor-grabbing touch-none"
        style={{
          width: OUTER_RADIUS * 2,
          height: OUTER_RADIUS * 2,
          backgroundColor: 'rgba(10, 14, 19, 0.78)',
          borderColor: isSprinting
            ? 'rgba(245, 158, 11, 0.75)'
            : isActive
              ? 'rgba(226, 232, 240, 0.45)'
              : 'rgba(148, 163, 184, 0.25)',
        }}
      >
        {/* Subtle cardinal ticks */}
        <div className="pointer-events-none absolute inset-2 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute top-1.5 w-1 h-2 bg-slate-400/50 rounded-full" />
        <div className="pointer-events-none absolute bottom-1.5 w-1 h-2 bg-slate-400/50 rounded-full" />
        <div className="pointer-events-none absolute left-1.5 h-1 w-2 bg-slate-400/50 rounded-full" />
        <div className="pointer-events-none absolute right-1.5 h-1 w-2 bg-slate-400/50 rounded-full" />

        {/* Thumb Knob */}
        <div
          className="pointer-events-none rounded-full border shadow-lg transition-colors duration-100"
          style={{
            width: KNOB_RADIUS * 2,
            height: KNOB_RADIUS * 2,
            transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
            backgroundColor: isSprinting
              ? 'rgba(245, 158, 11, 0.9)'
              : isActive
                ? 'rgba(226, 232, 240, 0.92)'
                : 'rgba(148, 163, 184, 0.75)',
            borderColor: isSprinting ? '#fef3c7' : '#ffffff',
          }}
        />
      </div>
      <span className="text-[11px] font-medium tracking-wide text-slate-300/80">
        {isSprinting ? 'Sprinting' : 'Move Stick'}
      </span>
    </div>
  );
};
