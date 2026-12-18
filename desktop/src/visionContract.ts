/**
 * Vision & Multimodal Capability Contract for MINI BLOB.
 *
 * Batch 4 enables user-triggered, ephemeral screen/window/region capture with
 * explicit preview & consent while strictly keeping camera, background capture,
 * automatic Ollama calls, and model loading disabled until Batch 5.
 */

export interface VisionCapabilityStatus {
  readonly phase: 2;
  readonly screenCaptureSupported: true;
  readonly continuousCaptureAllowed: false;
  readonly permanentStorageByDefault: false;
  readonly cameraSupported: false;
  readonly ollamaCallsAllowed: false;
  readonly modelLoadingAllowed: false;
  readonly explicitConsentRequired: true;
  readonly reason: string;
}

const BATCH_4_VISION_CAPABILITIES: VisionCapabilityStatus = Object.freeze({
  phase: 2,
  screenCaptureSupported: true,
  continuousCaptureAllowed: false,
  permanentStorageByDefault: false,
  cameraSupported: false,
  ollamaCallsAllowed: false,
  modelLoadingAllowed: false,
  explicitConsentRequired: true,
  reason:
    'User-triggered screen, window, and region capture is active with volatile RAM staging and explicit preview confirmation. Camera access, background capture, and local Ollama vision inference remain disabled in Batch 4.',
});

export function getPhase1VisionCapabilities(): VisionCapabilityStatus {
  return BATCH_4_VISION_CAPABILITIES;
}
