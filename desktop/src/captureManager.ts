import crypto from 'crypto';

export type CaptureMode = 'display' | 'window' | 'region';

export interface PixelSize {
  width: number;
  height: number;
}

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedRegionRect {
  displayId: string;
  rx: number;
  ry: number;
  rw: number;
  rh: number;
}

export interface CapturePolicyConfig {
  /** Null preserves native pixel resolution by default; number bounds long edge cleanly. */
  maxCaptureEdgePx: number | null;
  /** Dynamic physical hint ceiling passed to desktopCapturer.getSources across displays. */
  maxDisplayCaptureEdgePx: number;
  /** Maximum long-edge dimension for the lightweight UI preview thumbnail. */
  previewMaxEdgePx: number;
  /** Maximum PNG byte size permitted for the single RAM-staged screenshot. */
  maxStagingBytes: number;
  /** Volatile staging TTL in milliseconds before automatic buffer cleanup; null disables TTL. */
  stagingTtlMs: number | null;
}

export const DEFAULT_CAPTURE_POLICY: Readonly<CapturePolicyConfig> = Object.freeze({
  maxCaptureEdgePx: null,
  maxDisplayCaptureEdgePx: 7680,
  previewMaxEdgePx: 560,
  maxStagingBytes: 24 * 1024 * 1024,
  stagingTtlMs: 5 * 60 * 1000,
});

export interface DisplayCaptureTarget {
  id: string;
  sourceId: string;
  label: string;
  bounds: PixelRect;
  scaleFactor: number;
  physicalSize: PixelSize;
  primary: boolean;
}

export interface WindowCaptureTarget {
  id: string;
  name: string;
}

export interface CapturePreviewPayload {
  captureId: string;
  mode: CaptureMode;
  sourceLabel: string;
  width: number;
  height: number;
  scaleFactor: number;
  byteLength: number;
  previewDataUrl: string;
  confirmed: boolean;
  createdAt: number;
  storageNote: string;
}

export interface StagedCaptureRecord {
  captureId: string;
  mode: CaptureMode;
  sourceLabel: string;
  buffer: Buffer;
  width: number;
  height: number;
  scaleFactor: number;
  confirmed: boolean;
  createdAt: number;
}

export interface NativeImageLike {
  isEmpty?: () => boolean;
  getSize: () => PixelSize;
  resize: (opts: { width?: number; height?: number; quality?: 'good' | 'better' | 'best' }) => NativeImageLike;
  crop?: (rect: PixelRect) => NativeImageLike;
  toPNG: () => Buffer;
}

export const STORAGE_NOTE_RAM_ONLY =
  'Stored temporarily in RAM only · Not saved to disk · Zero AI calls in Batch 4';

export function normalizeCapturePolicy(
  base: CapturePolicyConfig = DEFAULT_CAPTURE_POLICY,
  override?: Partial<CapturePolicyConfig> | null
): CapturePolicyConfig {
  const merged = { ...base, ...(override || {}) };
  const maxCaptureEdgePx =
    merged.maxCaptureEdgePx === null || merged.maxCaptureEdgePx === undefined
      ? null
      : Math.max(128, Math.round(Number(merged.maxCaptureEdgePx) || 0));
  const maxDisplayCaptureEdgePx = Math.max(
    640,
    Math.min(15360, Math.round(Number(merged.maxDisplayCaptureEdgePx) || base.maxDisplayCaptureEdgePx))
  );
  const previewMaxEdgePx = Math.max(
    120,
    Math.min(1024, Math.round(Number(merged.previewMaxEdgePx) || base.previewMaxEdgePx))
  );
  const maxStagingBytes = Math.max(
    16 * 1024,
    Math.round(Number(merged.maxStagingBytes) || base.maxStagingBytes)
  );
  const stagingTtlMs =
    merged.stagingTtlMs === null || merged.stagingTtlMs === undefined
      ? null
      : Math.max(5000, Math.round(Number(merged.stagingTtlMs) || 0));

  return {
    maxCaptureEdgePx,
    maxDisplayCaptureEdgePx,
    previewMaxEdgePx,
    maxStagingBytes,
    stagingTtlMs,
  };
}

/**
 * Dynamically size Electron desktopCapturer's thumbnail hint across arbitrary monitor resolutions
 * and Windows display scale factors without hardcoding a single laptop profile.
 */
export function computeCaptureThumbnailHint(
  displays: Array<{ size: PixelSize; scaleFactor: number }>,
  policy: CapturePolicyConfig = DEFAULT_CAPTURE_POLICY
): PixelSize {
  let maxW = 1920;
  let maxH = 1080;
  if (Array.isArray(displays) && displays.length > 0) {
    maxW = 0;
    maxH = 0;
    for (const d of displays) {
      const sf = Number.isFinite(d.scaleFactor) && d.scaleFactor > 0 ? d.scaleFactor : 1;
      const pw = Math.round(Math.max(1, Number(d.size?.width) || 0) * sf);
      const ph = Math.round(Math.max(1, Number(d.size?.height) || 0) * sf);
      if (pw > maxW) maxW = pw;
      if (ph > maxH) maxH = ph;
    }
  }
  const ceiling = policy.maxDisplayCaptureEdgePx;
  const maxSide = Math.max(maxW, maxH);
  if (maxSide > ceiling && maxSide > 0) {
    const scale = ceiling / maxSide;
    return {
      width: Math.max(320, Math.round(maxW * scale)),
      height: Math.max(240, Math.round(maxH * scale)),
    };
  }
  return {
    width: Math.max(320, maxW),
    height: Math.max(240, maxH),
  };
}

export function normalizeRegionRect(raw: unknown): {
  ok: boolean;
  rect?: NormalizedRegionRect;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Region selection payload must be an object.' };
  }
  const obj = raw as Record<string, unknown>;
  const displayId = typeof obj.displayId === 'string' ? obj.displayId.trim() : String(obj.displayId ?? '').trim();
  if (!displayId) {
    return { ok: false, error: 'Region selection missing target display ID.' };
  }
  const rx = Number(obj.rx);
  const ry = Number(obj.ry);
  const rw = Number(obj.rw);
  const rh = Number(obj.rh);
  if (![rx, ry, rw, rh].every((n) => Number.isFinite(n))) {
    return { ok: false, error: 'Region coordinates must be finite numbers.' };
  }
  const clampedRx = Math.max(0, Math.min(1, rx));
  const clampedRy = Math.max(0, Math.min(1, ry));
  const clampedRw = Math.max(0, Math.min(1 - clampedRx, rw));
  const clampedRh = Math.max(0, Math.min(1 - clampedRy, rh));
  if (clampedRw <= 0 || clampedRh <= 0) {
    return { ok: false, error: 'Selected region is empty.' };
  }
  return {
    ok: true,
    rect: {
      displayId,
      rx: clampedRx,
      ry: clampedRy,
      rw: clampedRw,
      rh: clampedRh,
    },
  };
}

/**
 * Compute pixel crop bounds directly against the authoritative NativeImage.getSize() dimensions
 * so mixed Windows DPI scaling across monitors never drifts or overflows bitmap edges.
 */
export function computePhysicalCropRect(
  normalized: NormalizedRegionRect,
  authoritativeImageSize: PixelSize,
  minPixels: number = 12
): { ok: boolean; rect?: PixelRect; error?: string } {
  const imgW = Math.floor(Number(authoritativeImageSize?.width) || 0);
  const imgH = Math.floor(Number(authoritativeImageSize?.height) || 0);
  if (imgW < minPixels || imgH < minPixels) {
    return { ok: false, error: 'Captured display bitmap is empty or unavailable.' };
  }

  const x = Math.max(0, Math.min(imgW - 1, Math.round(normalized.rx * imgW)));
  const y = Math.max(0, Math.min(imgH - 1, Math.round(normalized.ry * imgH)));
  const rawW = Math.round(normalized.rw * imgW);
  const rawH = Math.round(normalized.rh * imgH);
  const width = Math.max(0, Math.min(imgW - x, rawW));
  const height = Math.max(0, Math.min(imgH - y, rawH));

  if (width < minPixels || height < minPixels) {
    return {
      ok: false,
      error: `Selected region is too small (${width}×${height} px). Drag at least ${minPixels}×${minPixels} px.`,
    };
  }

  return {
    ok: true,
    rect: { x, y, width, height },
  };
}

function resizeProportionally(img: NativeImageLike, maxEdgePx: number): NativeImageLike {
  const sz = img.getSize();
  const longEdge = Math.max(sz.width, sz.height);
  if (longEdge <= maxEdgePx || longEdge <= 0) {
    return img;
  }
  const scale = maxEdgePx / longEdge;
  return img.resize({
    width: Math.max(1, Math.round(sz.width * scale)),
    height: Math.max(1, Math.round(sz.height * scale)),
    quality: 'best',
  });
}

/**
 * Encode an image preserving native quality by default, while enforcing maxStagingBytes
 * and an optional maxCaptureEdgePx ceiling so volatile RAM use remains bounded.
 */
export function encodeWithinStagingPolicy(
  sourceImg: NativeImageLike,
  rawPolicy?: Partial<CapturePolicyConfig> | null
): {
  buffer: Buffer;
  width: number;
  height: number;
  previewDataUrl: string;
} {
  if (!sourceImg || (typeof sourceImg.isEmpty === 'function' && sourceImg.isEmpty())) {
    throw new Error('Captured image is empty (target may be minimized, protected by DRM, or elevated).');
  }

  const policy = normalizeCapturePolicy(DEFAULT_CAPTURE_POLICY, rawPolicy);
  const initialSize = sourceImg.getSize();
  if (initialSize.width <= 0 || initialSize.height <= 0) {
    throw new Error('Captured image returned zero pixel dimensions.');
  }

  let working: NativeImageLike =
    policy.maxCaptureEdgePx !== null
      ? resizeProportionally(sourceImg, policy.maxCaptureEdgePx)
      : sourceImg;

  let pngBuffer = working.toPNG();
  if (pngBuffer.length === 0) {
    throw new Error('Could not encode captured image.');
  }

  // Enforce maxStagingBytes cleanly with bounded proportional downscaling if exceeded
  for (let attempt = 0; attempt < 3 && pngBuffer.length > policy.maxStagingBytes; attempt++) {
    const ratio = Math.sqrt(policy.maxStagingBytes / pngBuffer.length) * 0.9;
    pngBuffer.fill(0);
    const curSize = working.getSize();
    const nextEdge = Math.max(
      64,
      Math.round(Math.max(curSize.width, curSize.height) * Math.min(0.85, Math.max(0.25, ratio)))
    );
    working = resizeProportionally(working, nextEdge);
    pngBuffer = working.toPNG();
  }

  if (pngBuffer.length > policy.maxStagingBytes) {
    const overBytes = pngBuffer.length;
    pngBuffer.fill(0);
    throw new Error(
      `Captured screenshot (${Math.round(overBytes / 1024)} KB) exceeds the ${Math.round(
        policy.maxStagingBytes / 1024
      )} KB RAM staging limit.`
    );
  }

  const finalSize = working.getSize();
  const previewImg = resizeProportionally(working, policy.previewMaxEdgePx);
  let previewBuf = previewImg.toPNG();
  const previewDataUrl = `data:image/png;base64,${previewBuf.toString('base64')}`;
  previewBuf.fill(0);

  return {
    buffer: pngBuffer,
    width: finalSize.width,
    height: finalSize.height,
    previewDataUrl,
  };
}

/**
 * Single-slot volatile RAM staging store for explicit-consent screen captures.
 * Never persists screenshots to disk and clears owned buffers on overwrite, discard, or TTL expiry.
 */
export class CaptureStagingStore {
  private current: StagedCaptureRecord | null = null;
  private ttlTimer: NodeJS.Timeout | null = null;
  private policy: CapturePolicyConfig;

  constructor(policy?: Partial<CapturePolicyConfig>) {
    this.policy = normalizeCapturePolicy(DEFAULT_CAPTURE_POLICY, policy);
  }

  getPolicy(): CapturePolicyConfig {
    return { ...this.policy };
  }

  updatePolicy(override: Partial<CapturePolicyConfig>): CapturePolicyConfig {
    this.policy = normalizeCapturePolicy(this.policy, override);
    return this.getPolicy();
  }

  private clearTimer(): void {
    if (this.ttlTimer) {
      clearTimeout(this.ttlTimer);
      this.ttlTimer = null;
    }
  }

  private releaseCurrent(): void {
    this.clearTimer();
    if (this.current) {
      try {
        this.current.buffer.fill(0);
      } catch {
        // Ignore non-writable/detached edge case
      }
      this.current = null;
    }
  }

  stage(input: {
    mode: CaptureMode;
    sourceLabel: string;
    buffer: Buffer;
    width: number;
    height: number;
    scaleFactor: number;
    previewDataUrl: string;
  }): CapturePreviewPayload {
    if (!Buffer.isBuffer(input.buffer) || input.buffer.length === 0) {
      throw new Error('Cannot stage an empty screenshot buffer.');
    }
    if (input.buffer.length > this.policy.maxStagingBytes) {
      throw new Error('Screenshot buffer exceeds configured maxStagingBytes limit.');
    }

    this.releaseCurrent();

    const captureId = crypto.randomUUID();
    const createdAt = Date.now();
    this.current = {
      captureId,
      mode: input.mode,
      sourceLabel: input.sourceLabel.slice(0, 140),
      buffer: input.buffer,
      width: input.width,
      height: input.height,
      scaleFactor: input.scaleFactor,
      confirmed: false,
      createdAt,
    };

    if (this.policy.stagingTtlMs !== null) {
      this.ttlTimer = setTimeout(() => {
        if (this.current?.captureId === captureId) {
          this.releaseCurrent();
        }
      }, this.policy.stagingTtlMs);
      if (typeof this.ttlTimer.unref === 'function') {
        this.ttlTimer.unref();
      }
    }

    return {
      captureId,
      mode: this.current.mode,
      sourceLabel: this.current.sourceLabel,
      width: this.current.width,
      height: this.current.height,
      scaleFactor: this.current.scaleFactor,
      byteLength: this.current.buffer.length,
      previewDataUrl: input.previewDataUrl,
      confirmed: false,
      createdAt,
      storageNote: STORAGE_NOTE_RAM_ONLY,
    };
  }

  confirm(captureId: string): { ok: true; captureId: string; confirmed: true } | { ok: false; error: string } {
    if (!this.current || this.current.captureId !== captureId) {
      return { ok: false, error: 'Staged capture expired or was already discarded.' };
    }
    this.current.confirmed = true;
    return { ok: true, captureId, confirmed: true };
  }

  discard(captureId?: string): boolean {
    if (!this.current) return false;
    if (captureId && this.current.captureId !== captureId) {
      return false;
    }
    this.releaseCurrent();
    return true;
  }

  consumeConfirmed(captureId: string): {
    captureId: string;
    mode: CaptureMode;
    sourceLabel: string;
    buffer: Buffer;
    width: number;
    height: number;
  } | null {
    if (!this.current || this.current.captureId !== captureId || !this.current.confirmed) {
      return null;
    }
    const copy = Buffer.from(this.current.buffer);
    const meta = {
      captureId: this.current.captureId,
      mode: this.current.mode,
      sourceLabel: this.current.sourceLabel,
      buffer: copy,
      width: this.current.width,
      height: this.current.height,
    };
    this.releaseCurrent();
    return meta;
  }

  getMeta(): Omit<StagedCaptureRecord, 'buffer'> & { byteLength: number } | null {
    if (!this.current) return null;
    return {
      captureId: this.current.captureId,
      mode: this.current.mode,
      sourceLabel: this.current.sourceLabel,
      width: this.current.width,
      height: this.current.height,
      scaleFactor: this.current.scaleFactor,
      confirmed: this.current.confirmed,
      createdAt: this.current.createdAt,
      byteLength: this.current.buffer.length,
    };
  }

  clear(): void {
    this.releaseCurrent();
  }
}
