import type { Bounds, Point, Stroke } from '../types/aircanvas';

let strokeIdCounter = 0;

export function createStrokeId(): string {
  strokeIdCounter += 1;
  return `stroke-${Date.now().toString(36)}-${strokeIdCounter}`;
}

export function dist(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Adaptive exponential moving average smoothing:
 * suppresses micro-jitter when writing slowly while keeping fast strokes snappy.
 */
export function smoothPoint(
  prev: Point | null,
  target: Point,
  baseAlpha = 0.32,
  fastAlpha = 0.72,
  fastThresholdPx = 38
): Point {
  if (!prev) {
    return { x: target.x, y: target.y };
  }
  const d = dist(prev, target);
  const t = Math.min(1, d / fastThresholdPx);
  const alpha = baseAlpha + (fastAlpha - baseAlpha) * t;
  return {
    x: prev.x + (target.x - prev.x) * alpha,
    y: prev.y + (target.y - prev.y) * alpha,
  };
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq === 0) return dist(p, a);
  let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = a.x + t * vx;
  const projY = a.y + t * vy;
  return Math.hypot(p.x - projX, p.y - projY);
}

export function distanceToStroke(stroke: Stroke, point: Point): number {
  const pts = stroke.points;
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return dist(pts[0], point);
  let min = Infinity;
  for (let i = 1; i < pts.length; i += 1) {
    const d = distToSegment(point, pts[i - 1], pts[i]);
    if (d < min) min = d;
  }
  return min;
}

export function getStrokeBounds(stroke: Stroke): Bounds | null {
  if (stroke.points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of stroke.points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = Math.max(4, stroke.width * 0.5);
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  return {
    minX,
    minY,
    maxX,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function getAllStrokesBounds(strokes: Stroke[]): Bounds | null {
  if (strokes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasPoint = false;
  for (const stroke of strokes) {
    const b = getStrokeBounds(stroke);
    if (!b) continue;
    hasPoint = true;
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  if (!hasPoint) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Splits strokes cleanly wherever the circular eraser passes through,
 * preserving remaining segments as valid Stroke objects for accurate Undo/Redo/Move.
 */
export function eraseFromStrokes(
  strokes: Stroke[],
  center: Point,
  radius: number
): { nextStrokes: Stroke[]; changed: boolean } {
  const nextStrokes: Stroke[] = [];
  let changed = false;

  for (const stroke of strokes) {
    const pts = stroke.points;
    if (pts.length === 0) continue;

    const effectiveRadius = radius + stroke.width * 0.45;

    // Quick bounding box rejection
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (
      center.x + effectiveRadius < minX ||
      center.x - effectiveRadius > maxX ||
      center.y + effectiveRadius < minY ||
      center.y - effectiveRadius > maxY
    ) {
      nextStrokes.push(stroke);
      continue;
    }

    if (pts.length === 1) {
      if (dist(pts[0], center) <= effectiveRadius) {
        changed = true;
      } else {
        nextStrokes.push(stroke);
      }
      continue;
    }

    // Walk segments and split around points/segments that intersect the eraser circle
    const segments: Point[][] = [];
    let current: Point[] = [];
    let strokeWasCut = false;

    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      const insidePoint = dist(p, center) <= effectiveRadius;
      const segHit =
        i > 0 && distToSegment(center, pts[i - 1], p) <= effectiveRadius;

      if (insidePoint || segHit) {
        strokeWasCut = true;
        if (current.length > 0) {
          segments.push(current);
          current = [];
        }
        // Only start a new segment from `p` if `p` itself is outside the eraser
        if (!insidePoint) {
          current.push({ x: p.x, y: p.y });
        }
      } else {
        current.push({ x: p.x, y: p.y });
      }
    }

    if (current.length > 0) {
      segments.push(current);
    }

    if (!strokeWasCut) {
      nextStrokes.push(stroke);
    } else {
      changed = true;
      if (segments.length === 1 && segments[0].length >= 2) {
        nextStrokes.push({
          ...stroke,
          id: createStrokeId(),
          points: segments[0],
        });
      } else {
        for (const seg of segments) {
          if (seg.length >= 2) {
            nextStrokes.push({
              id: createStrokeId(),
              points: seg,
              color: stroke.color,
              width: stroke.width,
            });
          } else if (seg.length === 1 && stroke.points.length <= 2) {
            nextStrokes.push({
              id: createStrokeId(),
              points: seg,
              color: stroke.color,
              width: stroke.width,
            });
          }
        }
      }
    }
  }

  return { nextStrokes, changed };
}

/**
 * Finds the stroke nearest to `point` within `hitThreshold`, or returns all stroke IDs
 * if grabbing near the center of the whole drawing while multiple strokes exist.
 */
export function findMoveTarget(
  strokes: Stroke[],
  point: Point,
  hitThreshold = 28
): { ids: string[]; isGroup: boolean } | null {
  if (strokes.length === 0) return null;

  let nearestStroke: Stroke | null = null;
  let nearestDist = Infinity;

  for (let i = strokes.length - 1; i >= 0; i -= 1) {
    const s = strokes[i];
    const d = distanceToStroke(s, point) - s.width * 0.5;
    if (d < nearestDist) {
      nearestDist = d;
      nearestStroke = s;
    }
  }

  if (nearestStroke && nearestDist <= hitThreshold) {
    return { ids: [nearestStroke.id], isGroup: false };
  }

  // Fallback: if near the center of the full drawing bounding box, grab the whole drawing
  if (strokes.length >= 1) {
    const allBounds = getAllStrokesBounds(strokes);
    if (allBounds) {
      const centerDist = dist(point, { x: allBounds.cx, y: allBounds.cy });
      const grabRadius = Math.max(48, Math.min(90, Math.min(allBounds.width, allBounds.height) * 0.28));
      if (centerDist <= grabRadius) {
        return { ids: strokes.map((s) => s.id), isGroup: strokes.length > 1 };
      }
    }
  }

  return null;
}

export function translateStrokes(
  strokes: Stroke[],
  targetIds: Set<string>,
  dx: number,
  dy: number
): Stroke[] {
  return strokes.map((stroke) => {
    if (!targetIds.has(stroke.id)) return stroke;
    return {
      ...stroke,
      points: stroke.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
    };
  });
}

/**
 * Renders a stroke using smooth quadratic midpoint interpolation.
 */
export function renderStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  options?: { highlight?: boolean; alpha?: number }
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (options?.alpha !== undefined) {
    ctx.globalAlpha = options.alpha;
  }

  if (options?.highlight) {
    ctx.shadowColor = '#06B6D4';
    ctx.shadowBlur = 16;
  } else {
    // Subtle optical crispness glow for bright strokes
    ctx.shadowColor = 'rgba(0,0,0,0.16)';
    ctx.shadowBlur = stroke.width * 0.35;
  }

  if (pts.length === 1) {
    ctx.fillStyle = stroke.color;
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, Math.max(1.5, stroke.width * 0.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.width;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);

  if (pts.length === 2) {
    ctx.lineTo(pts[1].x, pts[1].y);
  } else {
    for (let i = 1; i < pts.length - 1; i += 1) {
      const midX = (pts[i].x + pts[i + 1].x) * 0.5;
      const midY = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
  }

  ctx.stroke();
  ctx.restore();
}

/**
 * Estimates average perceived luminance (0..255) of a video frame.
 */
export function estimateVideoLuminance(
  video: HTMLVideoElement,
  sampleCanvas: HTMLCanvasElement
): number | null {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }
  const w = 32;
  const h = 24;
  if (sampleCanvas.width !== w) sampleCanvas.width = w;
  if (sampleCanvas.height !== h) sampleCanvas.height = h;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  let total = 0;
  const pixels = w * h;
  for (let i = 0; i < data.length; i += 4) {
    // Rec. 709 perceived luminance
    total += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  return total / pixels;
}
