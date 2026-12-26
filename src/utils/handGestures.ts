import {
  FilesetResolver,
  HandLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import type { GestureType, Point } from '../types/aircanvas';

const WASM_CDN_PRIMARY =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const WASM_CDN_FALLBACK =
  'https://unpkg.com/@mediapipe/tasks-vision@1.5.0/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/** MediaPipe 21-landmark skeleton connections */
export const HAND_CONNECTIONS: ReadonlyArray<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [0, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [0, 13], [13, 14], [14, 15], [15, 16],// Ring
  [0, 17], [17, 18], [18, 19], [19, 20],// Pinky
  [5, 9], [9, 13], [13, 17],            // Palm arch
];

export const FINGERTIP_INDICES = [4, 8, 12, 16, 20] as const;

export async function createHandLandmarker(): Promise<HandLandmarker> {
  let vision;
  try {
    vision = await FilesetResolver.forVisionTasks(WASM_CDN_PRIMARY);
  } catch {
    vision = await FilesetResolver.forVisionTasks(WASM_CDN_FALLBACK);
  }

  try {
    return await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.62,
      minHandPresenceConfidence: 0.62,
      minTrackingConfidence: 0.58,
    });
  } catch {
    // Graceful CPU fallback when WebGL2 GPU delegate is unavailable
    return await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate: 'CPU',
      },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.55,
    });
  }
}

function lmDist(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Maps a normalized camera landmark (0..1) into mirrored viewport coordinates,
 * accurately accounting for object-cover aspect-ratio cropping of the <video>.
 */
export function mapLandmarkToViewport(
  lm: NormalizedLandmark,
  videoWidth: number,
  videoHeight: number,
  viewportWidth: number,
  viewportHeight: number
): Point {
  if (videoWidth <= 0 || videoHeight <= 0) {
    return {
      x: (1 - lm.x) * viewportWidth,
      y: lm.y * viewportHeight,
    };
  }

  const videoAspect = videoWidth / videoHeight;
  const viewAspect = viewportWidth / viewportHeight;

  let drawW = viewportWidth;
  let drawH = viewportHeight;
  let offsetX = 0;
  let offsetY = 0;

  if (viewAspect > videoAspect) {
    // Video is scaled to match viewport width and cropped top/bottom
    drawW = viewportWidth;
    drawH = viewportWidth / videoAspect;
    offsetY = (viewportHeight - drawH) * 0.5;
  } else {
    // Video is scaled to match viewport height and cropped left/right
    drawH = viewportHeight;
    drawW = viewportHeight * videoAspect;
    offsetX = (viewportWidth - drawW) * 0.5;
  }

  // Mirror horizontally to match video `transform: scaleX(-1)`
  const mirroredX = 1 - lm.x;
  return {
    x: mirroredX * drawW + offsetX,
    y: lm.y * drawH + offsetY,
  };
}

export interface RawGestureClassification {
  gesture: GestureType;
  pinchRatio: number;
  palmSizePx: number;
}

/**
 * Scale-invariant hand gesture classifier using MediaPipe's 21 landmarks.
 * Uses ratios relative to palm size (wrist -> middle MCP) so gestures work
 * reliably regardless of hand distance from the camera or tilt angle.
 */
export function classifyHandGesture(
  landmarks: NormalizedLandmark[],
  previousGesture: GestureType,
  viewportWidth: number,
  viewportHeight: number
): RawGestureClassification {
  const wrist = landmarks[0];
  const thumbCmc = landmarks[1];
  const thumbMcp = landmarks[2];
  const thumbIp = landmarks[3];
  const thumbTip = landmarks[4];

  const indexMcp = landmarks[5];
  const indexPip = landmarks[6];
  const indexTip = landmarks[8];

  const middleMcp = landmarks[9];
  const middlePip = landmarks[10];
  const middleTip = landmarks[12];

  const ringMcp = landmarks[13];
  const ringPip = landmarks[14];
  const ringTip = landmarks[16];

  const pinkyMcp = landmarks[17];
  const pinkyPip = landmarks[18];
  const pinkyTip = landmarks[20];

  const palmSize = Math.max(0.06, lmDist(wrist, middleMcp));
  const palmSizePx = palmSize * Math.min(viewportWidth, viewportHeight);

  // Determine finger extension via tip-to-wrist distance compared to PIP-to-wrist
  const isExtended = (
    tip: NormalizedLandmark,
    pip: NormalizedLandmark,
    mcp: NormalizedLandmark,
    threshold = 1.1
  ) => {
    const dTip = lmDist(wrist, tip);
    const dPip = lmDist(wrist, pip);
    const dMcp = lmDist(wrist, mcp);
    return dTip > dPip * threshold && dTip > dMcp * 1.15;
  };

  const isCurled = (
    tip: NormalizedLandmark,
    pip: NormalizedLandmark,
    mcp: NormalizedLandmark
  ) => {
    const dTip = lmDist(wrist, tip);
    const dPip = lmDist(wrist, pip);
    const dMcp = lmDist(wrist, mcp);
    return dTip < dPip * 1.07 || dTip < dMcp * 1.12;
  };

  const indexUp = isExtended(indexTip, indexPip, indexMcp, 1.1);
  const middleUp = isExtended(middleTip, middlePip, middleMcp, 1.1);
  const ringUp = isExtended(ringTip, ringPip, ringMcp, 1.08);
  const pinkyUp = isExtended(pinkyTip, pinkyPip, pinkyMcp, 1.08);

  const indexCurled = isCurled(indexTip, indexPip, indexMcp);
  const middleCurled = isCurled(middleTip, middlePip, middleMcp);
  const ringCurled = isCurled(ringTip, ringPip, ringMcp);
  const pinkyCurled = isCurled(pinkyTip, pinkyPip, pinkyMcp);

  // Thumb extension relative to palm center & pinky MCP
  const thumbSpan = lmDist(thumbTip, pinkyMcp);
  const thumbIpSpan = lmDist(thumbIp, pinkyMcp);
  const thumbOut =
    thumbSpan > thumbIpSpan * 1.06 && lmDist(thumbTip, indexMcp) > palmSize * 0.42;
  const thumbTucked = lmDist(thumbTip, indexMcp) < palmSize * 0.58 || thumbSpan < thumbIpSpan * 1.04;

  // Pinch distance between thumb tip and index tip normalized by palm size
  const pinchRatio = lmDist(thumbTip, indexTip) / palmSize;
  const pinchEnterThreshold = 0.34;
  const pinchExitThreshold = 0.48; // Hysteresis prevents dropping a drag mid-move
  const isPinching =
    previousGesture === 'move'
      ? pinchRatio < pinchExitThreshold
      : pinchRatio < pinchEnterThreshold;

  // Also ensure we're not accidentally triggering pinch when making a tight closed fist
  const isClosedFist =
    indexCurled && middleCurled && ringCurled && pinkyCurled &&
    lmDist(thumbTip, middleMcp) < palmSize * 0.88 &&
    lmDist(indexTip, indexMcp) < palmSize * 0.62 &&
    lmDist(middleTip, middleMcp) < palmSize * 0.68 &&
    thumbTucked;

  if (isClosedFist) {
    return { gesture: 'fist', pinchRatio, palmSizePx };
  }

  // Open palm (all 5 fingers UP, or 4 fingers spread clearly with thumb out) -> Erase
  if (indexUp && middleUp && ringUp && pinkyUp && (thumbOut || lmDist(thumbTip, thumbMcp) > palmSize * 0.36)) {
    return { gesture: 'erase', pinchRatio, palmSizePx };
  }

  // Pinch (thumb tip touching index tip) -> Move / Drag
  if (isPinching && (!isClosedFist)) {
    return { gesture: 'move', pinchRatio, palmSizePx };
  }

  // Peace sign (Index + Middle UP, Ring + Pinky curled) -> Hover / Pause
  if (indexUp && middleUp && ringCurled && pinkyCurled) {
    return { gesture: 'hover', pinchRatio, palmSizePx };
  }

  // Index finger UP, others curled -> Draw / Write
  if (indexUp && middleCurled && ringCurled && pinkyCurled) {
    return { gesture: 'draw', pinchRatio, palmSizePx };
  }

  // Fallback for slightly relaxed thumb/cmc edge cases while holding peace/draw
  if (previousGesture === 'draw' && indexUp && !middleUp && !ringUp && !pinkyUp) {
    return { gesture: 'draw', pinchRatio, palmSizePx };
  }
  if (previousGesture === 'hover' && indexUp && middleUp && !ringUp && !pinkyUp) {
    return { gesture: 'hover', pinchRatio, palmSizePx };
  }
  if (previousGesture === 'erase' && indexUp && middleUp && ringUp && pinkyUp) {
    return { gesture: 'erase', pinchRatio, palmSizePx };
  }

  // If thumb is out and index is up only, still treat as draw
  if (indexUp && !middleUp && !ringUp && !pinkyUp) {
    return { gesture: 'draw', pinchRatio, palmSizePx };
  }

  // Fallback: keep idle/hover safe
  return { gesture: thumbCmc ? 'none' : 'none', pinchRatio, palmSizePx };
}
