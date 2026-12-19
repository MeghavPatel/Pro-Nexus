import React, { useEffect, useState } from 'react';
import { CompanionEyeState } from '../../types';

interface ExpressiveEyesProps {
  state?: CompanionEyeState;
  lookTarget?: { x: number; y: number } | null;
  size?: 'sm' | 'md';
}

export const ExpressiveEyes: React.FC<ExpressiveEyesProps> = ({
  state = 'idle',
  lookTarget = null,
  size = 'sm',
}) => {
  const [isBlinking, setIsBlinking] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => {
      setIsBlinking(true);
      setTimeout(() => setIsBlinking(false), 140);
    }, 3800);
    return () => clearInterval(interval);
  }, []);

  const offset = lookTarget
    ? {
        x: Math.max(-2, Math.min(2, (lookTarget.x - 140) / 70)),
        y: Math.max(-1.5, Math.min(1.5, (lookTarget.y - 30) / 40)),
      }
    : { x: 0, y: 0 };

  const eyeWidth = size === 'sm' ? 7 : 9;
  const eyeHeight = isBlinking ? 1.5 : state === 'happy' ? 4 : size === 'sm' ? 5 : 6;
  const eyeColor =
    state === 'listening'
      ? '#7DD3FC'
      : state === 'processing'
      ? '#38BDF8'
      : state === 'happy'
      ? '#6EE7B7'
      : '#E2E8F0';

  return (
    <div
      className="flex items-center justify-center gap-1.5 px-1.5 py-1 rounded-full bg-white/5 border border-white/10"
      aria-hidden="true"
    >
      {[0, 1].map((idx) => (
        <span
          key={idx}
          style={{
            width: eyeWidth,
            height: eyeHeight,
            backgroundColor: eyeColor,
            transform: `translate(${offset.x}px, ${offset.y}px)`,
            boxShadow: `0 0 8px ${eyeColor}`,
          }}
          className="block rounded-full transition-all duration-150"
        />
      ))}
    </div>
  );
};
