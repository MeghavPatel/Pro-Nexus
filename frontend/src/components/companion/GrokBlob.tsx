import React, { useEffect, useId, useState } from 'react';
import { CompanionEyeState } from '../../types';

interface GrokBlobProps {
  state?: CompanionEyeState;
  lookTarget?: { x: number; y: number } | null;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Spatial Glass Mini Blob matching the NEXUS visionOS design system.
 * Frosted crystal sphere with cyan-teal rim lighting and expressive orbital eyes.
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
      {/* Subtle outer iridescent aura when active */}
      <div
        className={`absolute inset-0 rounded-full blur-md transition-opacity duration-300 ${
          isListening
            ? 'bg-cyan-400/45 opacity-100 animate-pulse'
            : isSpeaking
            ? 'bg-emerald-400/40 opacity-100 animate-pulse'
            : isProcessing
            ? 'bg-sky-500/40 opacity-100 animate-pulse'
            : 'bg-sky-400/25 opacity-75'
        }`}
      />

      <svg
        width={dim}
        height={dim}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative z-10 drop-shadow-[0_3px_10px_rgba(0,102,204,0.30)]"
      >
        <defs>
          <radialGradient id={`core-${uid}`} cx="34%" cy="28%" r="74%">
            <stop offset="0%" stopColor={isSpeaking ? '#A7F3D0' : '#BAE6FD'} />
            <stop offset="42%" stopColor={isListening ? '#0284C7' : '#0071A4'} />
            <stop offset="82%" stopColor="#162033" />
            <stop offset="100%" stopColor="#0C0E14" />
          </radialGradient>

          <linearGradient id={`rim-${uid}`} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
            <stop offset="50%" stopColor={isSpeaking ? '#34D399' : '#38BDF8'} />
            <stop offset="100%" stopColor="#0066CC" />
          </linearGradient>

          <radialGradient id={`aurora-${uid}`} cx="50%" cy="55%" r="55%">
            <stop offset="0%" stopColor={isSpeaking ? '#34D399' : isListening ? '#67E8F9' : '#38BDF8'} stopOpacity="0.52" />
            <stop offset="65%" stopColor="#0066CC" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#0C0E14" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={`eye-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor={isSpeaking ? '#D1FAE5' : '#E0F2FE'} />
          </linearGradient>
        </defs>

        {/* Frosted spatial crystal orb */}
        <circle
          cx="32"
          cy="32"
          r="27.5"
          fill={`url(#core-${uid})`}
          stroke={`url(#rim-${uid})`}
          strokeWidth="2.2"
        />

        {/* Dynamic inner spatial shimmer */}
        <g className={isProcessing || isListening || isSpeaking ? 'animate-grok-swirl origin-center' : ''} opacity="0.92">
          <ellipse cx="32" cy="35" rx="20" ry="15" fill={`url(#aurora-${uid})`} />
        </g>

        {/* Crystal glass specular crescent */}
        <path
          d="M17 17C21 11.5 29 9.5 37 11C31 12.2 24.5 14.5 19.5 20.5C17.8 22.5 15.8 18.8 17 17Z"
          fill="white"
          fillOpacity="0.46"
        />

        {/* Expressive frosted orbital eyes */}
        <g
          transform={`translate(${pupilOffset.x}, ${pupilOffset.y})`}
          className="transition-transform duration-150"
        >
          <ellipse
            cx="22.5"
            cy="32"
            rx="5.2"
            ry={blink ? 0.7 : isProcessing ? 3.8 : 6.4}
            transform="rotate(-8 22.5 32)"
            fill={`url(#eye-${uid})`}
          />
          <ellipse
            cx="41.5"
            cy="32"
            rx="5.2"
            ry={blink ? 0.7 : isProcessing ? 3.8 : 6.4}
            transform="rotate(8 41.5 32)"
            fill={`url(#eye-${uid})`}
          />
        </g>
      </svg>
    </div>
  );
};
