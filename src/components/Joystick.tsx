import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * Virtual joystick for touch devices. Reports a normalized vector where
 * +x is right and +y is forward (screen up). Magnitude > 0.86 makes the explorer run.
 */
export function Joystick({
  onChange,
  disabled = false,
}: {
  onChange: (x: number, y: number) => void;
  disabled?: boolean;
}) {
  const baseRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [active, setActive] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const updateFrom = useCallback((clientX: number, clientY: number) => {
    const base = baseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    if (!rect.width) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const travel = rect.width * 0.3;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > travel) {
      dx = (dx / len) * travel;
      dy = (dy / len) * travel;
    }
    setKnob({ x: dx, y: dy });
    // Screen up (negative dy) is forward (+y in world input).
    onChangeRef.current(dx / travel, -dy / travel);
  }, []);

  const reset = useCallback(() => {
    pointerRef.current = null;
    setActive(false);
    setKnob({ x: 0, y: 0 });
    onChangeRef.current(0, 0);
  }, []);

  useEffect(() => {
    if (disabled && active) reset();
  }, [disabled, active, reset]);

  const handleDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || pointerRef.current !== null) return;
    pointerRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* not fatal */
    }
    setActive(true);
    updateFrom(event.clientX, event.clientY);
  };

  const handleMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== event.pointerId) return;
    updateFrom(event.clientX, event.clientY);
  };

  const handleEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== event.pointerId) return;
    reset();
  };

  return (
    <div
      ref={baseRef}
      className={`joystick${active ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}`}
      role="group"
      aria-label="Movement joystick"
      data-testid="joystick"
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleEnd}
      onPointerCancel={handleEnd}
      onLostPointerCapture={handleEnd}
    >
      <span className="joystick-ring" aria-hidden="true" />
      <span
        className="joystick-knob"
        aria-hidden="true"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
      />
    </div>
  );
}
