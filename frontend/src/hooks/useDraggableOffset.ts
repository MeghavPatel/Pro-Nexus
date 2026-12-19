import { useRef, useState } from 'react';
import type React from 'react';

interface DragBoundsOptions {
  /** Minimum X offset (defaults to keeping element inside viewport horizontally) */
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  /** Optional native move callback (e.g., Electron standalone companion window) */
  onExternalMove?: (stepX: number, stepY: number) => void;
  /** Ignore drag starts from interactive child elements */
  ignoreSelector?: string;
}

/**
 * Shared pointer-drag hook supporting smooth GPU translate3d movement,
 * 4px click-vs-drag suppression, and viewport clamping.
 */
export function useDraggableOffset(options: DragBoundsOptions = {}) {
  const {
    ignoreSelector = 'button, input, textarea, a, select',
    onExternalMove,
  } = options;

  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const elementRef = useRef<HTMLElement | null>(null);
  const suppressClickRef = useRef(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (ignoreSelector && target.closest(ignoreSelector)) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const initialOffset = { ...offset };
    const rect = elementRef.current?.getBoundingClientRect();
    let lastScreenX = e.screenX;
    let lastScreenY = e.screenY;
    let moved = false;

    // Anchor base (untransformed) edges to compute safe viewport clamping
    const baseLeft = (rect?.left ?? 0) - initialOffset.x;
    const baseTop = (rect?.top ?? 0) - initialOffset.y;
    const width = rect?.width ?? 280;
    const height = rect?.height ?? 48;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;

      if (!moved && Math.hypot(dx, dy) > 4) {
        moved = true;
        setIsDragging(true);
      }
      if (!moved) return;

      if (onExternalMove) {
        const stepX = moveEvent.screenX - lastScreenX;
        const stepY = moveEvent.screenY - lastScreenY;
        lastScreenX = moveEvent.screenX;
        lastScreenY = moveEvent.screenY;
        if (stepX !== 0 || stepY !== 0) {
          onExternalMove(stepX, stepY);
        }
        return;
      }

      const defaultMinX = 12 - baseLeft;
      const defaultMaxX = Math.max(defaultMinX, window.innerWidth - width - 12 - baseLeft);
      const defaultMinY = 10 - baseTop;
      const defaultMaxY = Math.max(defaultMinY, window.innerHeight - height - 10 - baseTop);

      const minX = options.minX ?? defaultMinX;
      const maxX = options.maxX ?? defaultMaxX;
      const minY = options.minY ?? defaultMinY;
      const maxY = options.maxY ?? defaultMaxY;

      setOffset({
        x: Math.max(minX, Math.min(maxX, initialOffset.x + dx)),
        y: Math.max(minY, Math.min(maxY, initialOffset.y + dy)),
      });
    };

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      setIsDragging(false);

      if (moved) {
        suppressClickRef.current = true;
        requestAnimationFrame(() => {
          suppressClickRef.current = false;
        });
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  };

  return {
    elementRef,
    offset,
    isDragging,
    suppressClickRef,
    handlePointerDown,
  };
}
