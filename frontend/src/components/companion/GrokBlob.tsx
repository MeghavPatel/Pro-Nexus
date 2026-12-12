import React, { useEffect, useId, useState } from 'react';
import { CompanionEyeState } from '../../types';

interface GrokBlobProps {
  state?: CompanionEyeState;
  lookTarget?: { x: number; y: number } | null;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Grok-inspired liquid-obsidian cosmic companion orb with iridescent violet-cyan rim
 * and luminous slanted expressive eyes.
 */
export const GrokBlob: React.FC<GrokBlobProps> = ({
  state = 'idle',
  lookTarget = null,
  size = 'sm',
}) => {
  const uid = useId().replace(/:/g, '');
  const [blink, setBlink] = useState(false);
  const [pupilOffset, setPupilOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const scheduleBlink = () => {
      const delay = 3000 + Math.random() * 4200;
      timeout = setTimeout(() => {
        setBlink(true);
        setTimeout(() => {
          setBlink(false);
          scheduleBlink();
        }, 145);
      }, delay);
    };
    scheduleBlink();
    return () => clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!lookTarget) {
      setPupilOffset({ x: 0, y: 0 });
      return;
    }
    const offsetX = Math.max(-2.5, Math.min(2.5, (lookTarget.x - window.innerWidth / 2) / 90));
    const offsetY = Math.max(-2, Math.min(2, (lookTarget.y - 38) / 45));
    setPupilOffset({ x: offsetX, y: offsetY });
  }, [lookTarget]);

  const dim = size === 'lg' ? 52 : size === 'md' ? 36 : 26;
  const isProcessing = state === 'processing';
  const isListening = state === 'listening';
  const isSpeaking = state === 'speaking';

  return (
    <div
      className="relative shrink-0 select-none flex items-center justify-center animate-grok-float"
      style={{ width: dim, height: dim }}
    >
      {/* Subtle outer iridescent aura when working, listening, or speaking */}
      <div
        className={`absolute inset-0 rounded-full blur-md transition-opacity duration-300 ${
          isListening
            ? 'bg-cyan-400/40 opacity-100 animate-pulse'
            : isSpeaking
            ? 'bg-emerald-400/40 opacity-100 animate-pulse'
            : isProcessing
            ? 'bg-violet-500/40 opacity-100 animate-pulse'
            : 'bg-violet-500/20 opacity-75'
        }`}
      />

      <svg
        width={dim}
        height={dim}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative z-10 drop-shadow-[0_2px_10px_rgba(139,92,246,0.4)]"
      >
        <defs>
          <radialGradient id={`core-${uid}`} cx="36%" cy="30%" r="72%">
            <stop offset="0%" stopColor="#2E2656" />
            <stop offset="48%" stopColor="#141326" />
            <stop offset="85%" stopColor="#090B11" />
            <stop offset="100%" stopColor="#050609" />
          </radialGradient>

          <linearGradient id={`rim-${uid}`} x1="6" y1="8" x2="58" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isListening ? '#67E8F9' : isSpeaking ? '#6EE7B7' : '#C4B5FD'} />
            <stop offset="50%" stopColor={isSpeaking ? '#22D3EE' : '#8B5CF6'} />
            <stop offset="100%" stopColor="#22D3EE" />
          </linearGradient>

          <radialGradient id={`aurora-${uid}`} cx="50%" cy="55%" r="55%">
            <stop offset="0%" stopColor={isListening ? '#22D3EE' : isSpeaking ? '#34D399' : '#8B5CF6'} stopOpacity="0.45" />
            <stop offset="60%" stopColor="#38BDF8" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#090B11" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={`eye-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor={isListening ? '#A5F3FC' : isSpeaking ? '#A7F3D0' : '#DDD6FE'} />
          </linearGradient>
        </defs>

        {/* Organic liquid-obsidian body */}
        <path
          d="M32 4C48.5 4 59.5 14.5 59.5 31.2C59.5 48.2 47.8 59.5 31.6 59.5C15.2 59.5 4.5 48.6 4.5 32.4C4.5 15.8 16.2 4 32 4Z"
          fill={`url(#core-${uid})`}
          stroke={`url(#rim-${uid})`}
          strokeWidth="2"
        />

        {/* Swirling cosmic nebula core */}
        <g className={isProcessing || isListening || isSpeaking ? 'animate-grok-swirl origin-center' : ''} opacity="0.88">
          <ellipse cx="32" cy="35" rx="20" ry="15" fill={`url(#aurora-${uid})`} />
        </g>

        {/* Glossy liquid specular highlight */}
        <path
          d="M17 17C21 11.5 29 9.5 37 11C31 12.2 24.5 14.5 19.5 20.5C17.8 22.5 15.8 18.8 17 17Z"
          fill="white"
          fillOpacity="0.24"
        />

        {/* Luminous angled cosmic eyes */}
        <g
          transform={`translate(${pupilOffset.x}, ${pupilOffset.y})`}
          className="transition-transform duration-150"
        >
          {/* Left eye */}
          <ellipse
            cx="22.5"
            cy="31.5"
            rx="5.4"
            ry={blink ? 0.7 : isProcessing ? 3.8 : 6.6}
            transform="rotate(-10 22.5 31.5)"
            fill={`url(#eye-${uid})`}
          />
          {/* Right eye */}
          <ellipse
            cx="41.5"
            cy="31.5"
            rx="5.4"
            ry={blink ? 0.7 : isProcessing ? 3.8 : 6.6}
            transform="rotate(10 41.5 31.5)"
            fill={`url(#eye-${uid})`}
          />
        </g>
      </svg>
    </div>
  );
};
