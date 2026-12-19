import React, { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { NexusLogo } from '../brand/NexusLogo';

interface GlassIntroOverlayProps {
  onRevealStart?: () => void;
  onComplete: () => void;
}

/**
 * Connected 3-Act Intro Choreography (Matches User's Uploaded Luminous Horizon Reference):
 * - Act 1 (0s -> 2.3s): Apple NexusLogo + unhurried cursive "nexus" draw
 * - Act 2 (2.3s -> 4.25s): Luminous Horizon Light-Blade slices open the glowing NEXUS OS card
 * - Act 3 (4.25s -> 4.85s): Same light-blade sweeps open seamlessly into the live workspace
 */
export const GlassIntroOverlay: React.FC<GlassIntroOverlayProps> = ({
  onRevealStart,
  onComplete,
}) => {
  const [phase, setPhase] = useState<'drawing' | 'slit' | 'card' | 'expand' | 'done'>('drawing');
  const [typedReady, setTypedReady] = useState('');
  const mainPathRef = useRef<SVGPathElement | null>(null);
  const crossPathRef = useRef<SVGPathElement | null>(null);
  const onRevealStartRef = useRef(onRevealStart);
  const onCompleteRef = useRef(onComplete);

  onRevealStartRef.current = onRevealStart;
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const mainPath = mainPathRef.current;
    const crossPath = crossPathRef.current;

    if (mainPath) {
      const len = mainPath.getTotalLength();
      mainPath.style.strokeDasharray = `${len}`;
      mainPath.style.strokeDashoffset = `${len}`;
      mainPath.animate(
        [
          { strokeDashoffset: len, opacity: 0.25 },
          { strokeDashoffset: len * 0.9, opacity: 1, offset: 0.1 },
          { strokeDashoffset: 0, opacity: 1 },
        ],
        {
          duration: 1900,
          delay: 220,
          easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)',
          fill: 'forwards',
        }
      );
    }

    if (crossPath) {
      const clen = crossPath.getTotalLength();
      crossPath.style.strokeDasharray = `${clen}`;
      crossPath.style.strokeDashoffset = `${clen}`;
      crossPath.animate(
        [
          { strokeDashoffset: clen, opacity: 0 },
          { strokeDashoffset: clen, opacity: 1, offset: 0.05 },
          { strokeDashoffset: 0, opacity: 1 },
        ],
        {
          duration: 420,
          delay: 980,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        }
      );
    }

    const targetPhrase = 'Personal AI Workspace Ready';
    let typeTimer: ReturnType<typeof setInterval> | null = null;

    // Luminous horizon slit flashes open right after cursive draw
    const tSlit = setTimeout(() => {
      setPhase('slit');
    }, 2280);

    // Card unfolds directly from the horizon slit
    const tCard = setTimeout(() => {
      setPhase('card');
      let idx = 0;
      typeTimer = setInterval(() => {
        idx += 1;
        setTypedReady(targetPhrase.slice(0, idx));
        if (idx >= targetPhrase.length && typeTimer) {
          clearInterval(typeTimer);
        }
      }, 38);
    }, 2660);

    // Connected outward expansion + horizon blade sweep into live workspace
    const tExpand = setTimeout(() => {
      setPhase('expand');
      onRevealStartRef.current?.();
    }, 4350);

    const tDone = setTimeout(() => {
      setPhase('done');
      onCompleteRef.current();
    }, 4920);

    return () => {
      clearTimeout(tSlit);
      clearTimeout(tCard);
      clearTimeout(tExpand);
      clearTimeout(tDone);
      if (typeTimer) clearInterval(typeTimer);
    };
  }, []);

  if (phase === 'done') return null;

  return (
    <div
      onClick={() => {
        onRevealStartRef.current?.();
        setPhase('done');
        onCompleteRef.current();
      }}
      title="Click anywhere to skip"
      className={`fixed inset-0 z-50 flex items-center justify-center cursor-pointer transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[opacity] ${
        phase === 'expand' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        background:
          'radial-gradient(900px 600px at 50% 45%, rgba(255,255,255,0.94) 0%, rgba(232,234,238,0.98) 100%)',
      }}
    >
      {/* Act 1: Apple Logo + Cursive "nexus" Draw */}
      {phase === 'drawing' && (
        <div className="relative overflow-hidden rounded-[30px] px-11 py-8 flex flex-col items-center gap-4 border border-white bg-white/90 shadow-[0_20px_50px_-16px_rgba(17,19,23,0.14)]">
          <span className="intro-specular-sweep" />

          <div className="animate-glass-lens-in flex items-center justify-center">
            <NexusLogo size={46} variant="crystal" />
          </div>

          <svg
            width="210"
            height="58"
            viewBox="0 0 252 70"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-label="nexus"
          >
            <defs>
              <linearGradient id="appleHelloInk" x1="0" y1="0" x2="252" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#141518" />
                <stop offset="55%" stopColor="#1F2937" />
                <stop offset="100%" stopColor="#0071A4" />
              </linearGradient>
            </defs>

            <path
              ref={mainPathRef}
              d="M14 48 C18 33 22 21 24 21 C26 21 23 39 22 48 C26 34 34 21 40 21 C46 21 43 44 49 47 C55 50 66 39 74 33 C82 27 83 20 77 20 C70 20 64 31 66 41 C68 49 77 49 86 43 C93 38 98 25 104 22 C108 20 112 31 116 40 C120 48 124 49 129 44 C135 37 140 22 141 22 C142 22 138 39 141 46 C144 51 153 46 159 37 C163 30 166 22 167 22 C168 22 164 41 168 47 C172 52 183 45 190 36 C196 28 202 20 206 22 C209 24 202 29 208 35 C215 41 217 48 208 50 C200 52 195 47 201 43 C209 38 224 38 236 37"
              stroke="url(#appleHelloInk)"
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              ref={crossPathRef}
              d="M97 46 C104 37 111 28 119 21"
              stroke="url(#appleHelloInk)"
              strokeWidth="3.8"
              strokeLinecap="round"
            />
          </svg>
        </div>
      )}

      {/* Act 2A: Luminous Horizon Light-Blade Slit Opening on Light Pearl */}
      {phase === 'slit' && (
        <div className="relative w-[420px] max-w-[85vw] flex flex-col items-center">
          <div className="text-[12px] font-semibold tracking-wider uppercase text-ink-muted mb-2.5">
            NEXUS OS
          </div>
          <div className="relative w-full intro-horizon-wipe">
            <div className="horizon-light-blade" />
            <div className="horizon-light-bloom" />
          </div>
        </div>
      )}

      {/* Act 2B & Act 3: Frosted Pearl Glass Card Blooming From Slit -> Expanding Into Workspace */}
      {(phase === 'card' || phase === 'expand') && (
        <div
          className={`rounded-[28px] w-[396px] max-w-[90vw] border border-white bg-white/88 shadow-[0_28px_70px_-16px_rgba(17,19,23,0.16),0_0_0_1px_rgba(56,189,248,0.18),inset_0_1px_0_rgba(255,255,255,0.98)] transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[transform,opacity] ${
            phase === 'expand' ? 'scale-[1.72] opacity-0' : 'intro-card-bloom'
          }`}
        >
          <div className="px-7 py-6 flex flex-col items-center justify-center gap-3.5 text-center relative overflow-hidden">
            <span className="intro-specular-sweep" />
            <div className="flex items-center gap-2 px-3.5 py-1 rounded-full bg-obsidian text-white text-[11px] font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-sky-300" />
              <span>NEXUS OS</span>
            </div>
            <div className="text-[15px] font-semibold text-ink tracking-wide min-h-[22px]">
              {typedReady}
              <span className="inline-block w-[2px] h-4 bg-sky-500 ml-1 align-middle" />
            </div>
            <div className="text-[11px] text-ink-muted font-mono">
              Loading Today · Voice · Local Context
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
