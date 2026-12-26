import { useCallback, useEffect, useRef, useState } from 'react';
import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { AirToolbar } from './components/AirToolbar';
import { CameraFallback } from './components/CameraFallback';
import { GestureOverlayHUD } from './components/GestureOverlayHUD';
import {
  BRUSH_PRESETS,
  type BrushSizeKey,
  type CameraError,
  type CameraStatus,
  type CanvasMode,
  type GestureType,
  type Point,
  type Stroke,
  type ToolMode,
} from './types/aircanvas';
import {
  createStrokeId,
  eraseFromStrokes,
  estimateVideoLuminance,
  findMoveTarget,
  getAllStrokesBounds,
  getStrokeBounds,
  renderStroke,
  smoothPoint,
  translateStrokes,
} from './utils/geometry';
import {
  classifyHandGesture,
  createHandLandmarker,
  FINGERTIP_INDICES,
  HAND_CONNECTIONS,
  mapLandmarkToViewport,
} from './utils/handGestures';

const MAX_HISTORY = 60;
const DWELL_DURATION_MS = 800;
const FIST_CLEAR_DURATION_MS = 1500;
const LOW_LIGHT_THRESHOLD = 46;
const GESTURE_DEBOUNCE_FRAMES = 3;

function getBrushWidth(size: BrushSizeKey): number {
  return BRUSH_PRESETS.find((b) => b.key === size)?.width ?? 8;
}

function mapCameraError(err: unknown): CameraError {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name: string }).name);
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        kind: 'permission-denied',
        title: 'Camera access denied',
        message:
          'Allow camera permission in your browser address bar to track hand gestures, or switch to the board to draw with a mouse or touch.',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        kind: 'no-camera',
        title: 'No webcam detected',
        message:
          'Connect a camera to use air gestures. You can still draw, erase, move, and export directly on the board with a mouse or touch.',
      };
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return {
        kind: 'unknown',
        title: 'Camera is busy',
        message:
          'Another app or browser tab may be using your webcam. Close it and retry, or draw on the board.',
      };
    }
  }
  return {
    kind: 'unknown',
    title: 'Unable to start camera',
    message:
      'We could not access your webcam. Check your browser permissions and try again, or switch to the board.',
  };
}

export default function App() {
  // Core UI state (updated discretely, never per-frame)
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('ar');
  const [activeTool, setActiveTool] = useState<ToolMode>('pen');
  const [activeColor, setActiveColor] = useState<string>('#EF4444'); // Red default pen
  const [brushSize, setBrushSize] = useState<BrushSizeKey>('medium');
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);
  const [showArSkeleton, setShowArSkeleton] = useState(false);

  // Camera & tracking status
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('initializing');
  const [cameraError, setCameraError] = useState<CameraError | null>(null);
  const [fallbackDismissed, setFallbackDismissed] = useState(false);
  const [handDetected, setHandDetected] = useState(false);
  const [detectedGesture, setDetectedGesture] = useState<GestureType>('none');
  const [fistUiProgress, setFistUiProgress] = useState(0);
  const [lowLight, setLowLight] = useState(false);
  const [hoveredAirId, setHoveredAirId] = useState<string | null>(null);
  const [flashKey, setFlashKey] = useState(0);

  // DOM refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const luminanceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Mutable engine refs (zero React re-renders per frame)
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const undoStackRef = useRef<Stroke[][]>([]);
  const redoStackRef = useRef<Stroke[][]>([]);
  const strokesDirtyRef = useRef(true);

  // Mirror current UI settings into refs for the rAF loop
  const canvasModeRef = useRef(canvasMode);
  const activeToolRef = useRef(activeTool);
  const activeColorRef = useRef(activeColor);
  const brushWidthRef = useRef(getBrushWidth(brushSize));
  const showArSkeletonRef = useRef(showArSkeleton);

  useEffect(() => {
    canvasModeRef.current = canvasMode;
  }, [canvasMode]);
  useEffect(() => {
    activeToolRef.current = activeTool;
  }, [activeTool]);
  useEffect(() => {
    activeColorRef.current = activeColor;
  }, [activeColor]);
  useEffect(() => {
    brushWidthRef.current = getBrushWidth(brushSize);
  }, [brushSize]);
  useEffect(() => {
    showArSkeletonRef.current = showArSkeleton;
  }, [showArSkeleton]);

  // History helpers
  const syncHistoryFlags = useCallback(() => {
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
    setStrokeCount(strokesRef.current.length);
  }, []);

  const cloneStrokes = (list: Stroke[]): Stroke[] =>
    list.map((s) => ({
      ...s,
      points: s.points.map((p) => ({ x: p.x, y: p.y })),
    }));

  const pushUndoSnapshot = useCallback(
    (snapshot?: Stroke[]) => {
      const toSave = snapshot ? cloneStrokes(snapshot) : cloneStrokes(strokesRef.current);
      undoStackRef.current.push(toSave);
      if (undoStackRef.current.length > MAX_HISTORY) {
        undoStackRef.current.shift();
      }
      redoStackRef.current = [];
      syncHistoryFlags();
    },
    [syncHistoryFlags]
  );

  const handleUndo = useCallback(() => {
    if (activeStrokeRef.current) {
      activeStrokeRef.current = null;
    }
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current.push(cloneStrokes(strokesRef.current));
    strokesRef.current = prev;
    strokesDirtyRef.current = true;
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const handleRedo = useCallback(() => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(cloneStrokes(strokesRef.current));
    strokesRef.current = next;
    strokesDirtyRef.current = true;
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const handleClearAll = useCallback((withFlash = true) => {
    if (strokesRef.current.length === 0 && !activeStrokeRef.current) return;
    pushUndoSnapshot(strokesRef.current);
    activeStrokeRef.current = null;
    strokesRef.current = [];
    strokesDirtyRef.current = true;
    syncHistoryFlags();
    if (withFlash) {
      setFlashKey((k) => k + 1);
    }
  }, [pushUndoSnapshot, syncHistoryFlags]);

  const handleExportPng = useCallback(() => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const out = document.createElement('canvas');
    out.width = Math.round(width * dpr);
    out.height = Math.round(height * dpr);
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    // Match background to active canvas mode (transparent for AR mode!)
    if (canvasModeRef.current === 'dark') {
      ctx.fillStyle = '#0b0f17';
      ctx.fillRect(0, 0, width, height);
    } else if (canvasModeRef.current === 'light') {
      ctx.fillStyle = '#f6f7f9';
      ctx.fillRect(0, 0, width, height);
    }

    for (const stroke of strokesRef.current) {
      renderStroke(ctx, stroke);
    }
    if (activeStrokeRef.current) {
      renderStroke(ctx, activeStrokeRef.current);
    }

    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(
      now.getMinutes()
    ).padStart(2, '0')}`;
    const link = document.createElement('a');
    link.download = `aircanvas-${stamp}.png`;
    link.href = out.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, []);

  // Tracking & gesture state refs
  const lastVideoTimeRef = useRef(-1);
  const smoothedIndexRef = useRef<Point | null>(null);
  const smoothedPalmRef = useRef<Point | null>(null);
  const smoothedLandmarksRef = useRef<Point[] | null>(null);
  const rawGestureRef = useRef<GestureType>('none');
  const candidateGestureRef = useRef<GestureType>('none');
  const candidateFramesRef = useRef(0);
  const stableGestureRef = useRef<GestureType>('none');
  const lastHandSeenAtRef = useRef(0);

  // Move/drag state (shared cleanly between hand pinch & mouse/touch)
  const moveStateRef = useRef<{
    active: boolean;
    source: 'hand' | 'pointer' | null;
    targetIds: Set<string>;
    isGroup: boolean;
    lastPoint: Point | null;
    snapshotSaved: boolean;
  }>({
    active: false,
    source: null,
    targetIds: new Set(),
    isGroup: false,
    lastPoint: null,
    snapshotSaved: false,
  });

  // Hand eraser undo batching
  const eraseSessionRef = useRef<{
    active: boolean;
    changed: boolean;
    initialSnapshot: Stroke[] | null;
  }>({ active: false, changed: false, initialSnapshot: null });

  // Fist hold-to-clear state (1.5s)
  const fistStateRef = useRef<{
    startedAt: number | null;
    completedForHold: boolean;
    center: Point | null;
    progress: number;
  }>({ startedAt: null, completedForHold: false, center: null, progress: 0 });

  // Hover dwell-to-click state (0.8s)
  const dwellRef = useRef<{
    targetId: string | null;
    startedAt: number;
    progress: number;
    lockedAfterClick: boolean;
    cursor: Point | null;
  }>({
    targetId: null,
    startedAt: 0,
    progress: 0,
    lockedAfterClick: false,
    cursor: null,
  });

  // Pointer drawing state
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    pos: Point | null;
  }>({ active: false, pointerId: null, pos: null });

  // Keep latest callbacks accessible inside rAF without restarting loop
  const actionsRef = useRef({
    undo: handleUndo,
    redo: handleRedo,
    clear: handleClearAll,
    exportPng: handleExportPng,
    setMode: setCanvasMode,
    setTool: setActiveTool,
    setColor: setActiveColor,
    setBrush: setBrushSize,
    toggleSkeleton: () => setShowArSkeleton((v) => !v),
  });
  useEffect(() => {
    actionsRef.current = {
      undo: handleUndo,
      redo: handleRedo,
      clear: handleClearAll,
      exportPng: handleExportPng,
      setMode: setCanvasMode,
      setTool: setActiveTool,
      setColor: setActiveColor,
      setBrush: setBrushSize,
      toggleSkeleton: () => setShowArSkeleton((v) => !v),
    };
  }, [handleUndo, handleRedo, handleClearAll, handleExportPng]);

  const executeAirButton = useCallback((id: string) => {
    const acts = actionsRef.current;
    if (id.startsWith('color:')) {
      acts.setColor(id.slice('color:'.length));
      acts.setTool('pen');
      return;
    }
    if (id.startsWith('brush:')) {
      acts.setBrush(id.slice('brush:'.length) as BrushSizeKey);
      return;
    }
    if (id.startsWith('tool:')) {
      acts.setTool(id.slice('tool:'.length) as ToolMode);
      return;
    }
    if (id.startsWith('mode:')) {
      acts.setMode(id.slice('mode:'.length) as CanvasMode);
      return;
    }
    switch (id) {
      case 'action:undo':
        acts.undo();
        break;
      case 'action:redo':
        acts.redo();
        break;
      case 'action:clear':
        acts.clear(true);
        break;
      case 'action:export':
        acts.exportPng();
        break;
      case 'action:toggle-skeleton':
        acts.toggleSkeleton();
        break;
      case 'action:color-picker': {
        const el = document.querySelector<HTMLElement>('[data-air-button="action:color-picker"]');
        const input = el?.querySelector<HTMLInputElement>('input[type="color"]');
        input?.click();
        break;
      }
      case 'action:toggle-guide': {
        const el = document.querySelector<HTMLButtonElement>('[data-air-button="action:toggle-guide"]');
        el?.click();
        break;
      }
      default:
        break;
    }
  }, []);

  // Initialize camera + MediaPipe HandLandmarker
  const startCameraAndModel = useCallback(async () => {
    setCameraStatus('initializing');
    setCameraError(null);
    setFallbackDismissed(false);

    // Clean up any previous stream
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraStatus('error');
      setCameraError({
        kind: 'no-camera',
        title: 'Camera API unavailable',
        message:
          'Your browser does not support live webcam access on this page. Use a modern browser over HTTPS, or draw directly on the board.',
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
    } catch (err) {
      setCameraStatus('error');
      setCameraError(mapCameraError(err));
      return;
    }

    // Load MediaPipe HandLandmarker if not already loaded
    if (!handLandmarkerRef.current) {
      setCameraStatus('loading-model');
      try {
        handLandmarkerRef.current = await createHandLandmarker();
      } catch {
        setCameraStatus('error');
        setCameraError({
          kind: 'model-failed',
          title: 'Hand tracking failed to load',
          message:
            'Could not download the hand-tracking model. Check your internet connection and retry, or draw with a mouse or touch.',
        });
        return;
      }
    }

    lastVideoTimeRef.current = -1;
    setCameraStatus('ready');
  }, []);

  useEffect(() => {
    startCameraAndModel();
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (handLandmarkerRef.current) {
        handLandmarkerRef.current.close();
        handLandmarkerRef.current = null;
      }
    };
  }, [startCameraAndModel]);

  // Keep canvases sized cleanly for high-DPI viewports
  useEffect(() => {
    const resizeCanvases = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      for (const canvas of [drawCanvasRef.current, overlayCanvasRef.current]) {
        if (!canvas) continue;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
      }
      strokesDirtyRef.current = true;
    };

    resizeCanvases();
    window.addEventListener('resize', resizeCanvases);
    return () => window.removeEventListener('resize', resizeCanvases);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.key.toLowerCase() === 'p') setActiveTool('pen');
      if (e.key.toLowerCase() === 'e') setActiveTool('eraser');
      if (e.key.toLowerCase() === 'm') setActiveTool('move');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  // Finalize any active hand stroke cleanly
  const finalizeActiveStroke = useCallback(() => {
    const active = activeStrokeRef.current;
    if (!active) return;
    if (active.points.length > 0) {
      pushUndoSnapshot(strokesRef.current);
      strokesRef.current = [...strokesRef.current, active];
      strokesDirtyRef.current = true;
      syncHistoryFlags();
    }
    activeStrokeRef.current = null;
  }, [pushUndoSnapshot, syncHistoryFlags]);

  const finishEraseSession = useCallback(() => {
    const es = eraseSessionRef.current;
    if (es.active && es.changed && es.initialSnapshot) {
      undoStackRef.current.push(es.initialSnapshot);
      if (undoStackRef.current.length > MAX_HISTORY) undoStackRef.current.shift();
      redoStackRef.current = [];
      syncHistoryFlags();
    }
    eraseSessionRef.current = { active: false, changed: false, initialSnapshot: null };
  }, [syncHistoryFlags]);

  const finishMoveSession = useCallback(() => {
    if (moveStateRef.current.active) {
      moveStateRef.current = {
        active: false,
        source: null,
        targetIds: new Set(),
        isGroup: false,
        lastPoint: null,
        snapshotSaved: false,
      };
      strokesDirtyRef.current = true;
    }
  }, []);

  // Main decoupled requestAnimationFrame loop:
  // 1) Runs MediaPipe hand detection only when a new video frame arrives
  // 2) Runs gesture state machine (draw, hover+dwell, erase, pinch-move, fist-clear)
  // 3) Renders strokes canvas (when dirty) and lightweight ephemeral overlay canvas
  useEffect(() => {
    let rafId = 0;
    let lastLuminanceCheck = 0;
    let prevUiHandDetected = false;
    let prevUiGesture: GestureType = 'none';
    let prevUiFistProgress = 0;
    let prevUiHoveredId: string | null = null;
    let prevUiLowLight = false;
    let eraserRadiusPx = 56;

    const resetDwell = () => {
      dwellRef.current.targetId = null;
      dwellRef.current.progress = 0;
      dwellRef.current.lockedAfterClick = false;
      if (prevUiHoveredId !== null) {
        prevUiHoveredId = null;
        setHoveredAirId(null);
      }
    };

    const drawHandSkeleton = (
      ctx: CanvasRenderingContext2D,
      landmarks: Point[],
      isLightMode: boolean,
      gesture: GestureType
    ) => {
      ctx.save();
      const boneColor = isLightMode
        ? 'rgba(15, 23, 42, 0.38)'
        : 'rgba(226, 232, 240, 0.42)';
      const accentColor =
        gesture === 'draw'
          ? activeColorRef.current
          : gesture === 'erase'
            ? '#F59E0B'
            : gesture === 'move'
              ? '#06B6D4'
              : gesture === 'fist'
                ? '#F43F5E'
                : isLightMode
                  ? '#0284C7'
                  : '#22D3EE';

      ctx.strokeStyle = boneColor;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        const pa = landmarks[a];
        const pb = landmarks[b];
        if (!pa || !pb) continue;
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();

      for (let i = 0; i < landmarks.length; i += 1) {
        const p = landmarks[i];
        const isTip = (FINGERTIP_INDICES as readonly number[]).includes(i);
        ctx.beginPath();
        ctx.arc(p.x, p.y, isTip ? 4.5 : 2.8, 0, Math.PI * 2);
        ctx.fillStyle = isTip ? accentColor : isLightMode ? '#334155' : '#cbd5e1';
        ctx.fill();
      }
      ctx.restore();
    };

    const drawCursorReticle = (
      ctx: CanvasRenderingContext2D,
      pos: Point,
      gesture: GestureType,
      isLightMode: boolean
    ) => {
      const tool = activeToolRef.current;
      const color = activeColorRef.current;
      const brushW = brushWidthRef.current;

      ctx.save();

      if (gesture === 'hover') {
        // Sleek hollow hover reticle
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 13, 0, Math.PI * 2);
        ctx.strokeStyle = isLightMode ? 'rgba(2, 132, 199, 0.9)' : '#22D3EE';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = isLightMode ? '#0284C7' : '#22D3EE';
        ctx.fill();

        // Dwell-to-click radial progress ring (0.8s)
        const dwell = dwellRef.current;
        if (dwell.targetId && dwell.progress > 0 && !dwell.lockedAfterClick) {
          const r = 21;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
          ctx.strokeStyle = isLightMode
            ? 'rgba(15, 23, 42, 0.16)'
            : 'rgba(255, 255, 255, 0.22)';
          ctx.lineWidth = 3.5;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(
            pos.x,
            pos.y,
            r,
            -Math.PI / 2,
            -Math.PI / 2 + Math.PI * 2 * Math.min(1, dwell.progress)
          );
          ctx.strokeStyle = '#06B6D4';
          ctx.lineWidth = 3.5;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        ctx.restore();
        return;
      }

      if (gesture === 'move' || (gesture === 'draw' && tool === 'move')) {
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 15, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(6, 182, 212, 0.18)';
        ctx.fill();
        ctx.strokeStyle = '#06B6D4';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.restore();
        return;
      }

      if (gesture === 'draw' && tool === 'eraser') {
        const r = Math.max(22, brushW * 2.4);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
        ctx.fillStyle = isLightMode
          ? 'rgba(244, 63, 94, 0.12)'
          : 'rgba(255, 255, 255, 0.14)';
        ctx.fill();
        ctx.strokeStyle = isLightMode ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 1.75;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.restore();
        return;
      }

      // Active Pen Indicator (glowing dot reflecting color & brush size)
      const dotR = Math.max(4, brushW * 0.55);
      ctx.shadowColor = color;
      ctx.shadowBlur = gesture === 'draw' ? 16 : 8;

      ctx.beginPath();
      ctx.arc(pos.x, pos.y, dotR, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, dotR + 4, 0, Math.PI * 2);
      ctx.strokeStyle =
        color.toLowerCase() === '#ffffff'
          ? 'rgba(15, 23, 42, 0.55)'
          : 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    };

    const drawPalmEraser = (
      ctx: CanvasRenderingContext2D,
      palm: Point,
      radius: number,
      isLightMode: boolean
    ) => {
      ctx.save();
      const grad = ctx.createRadialGradient(palm.x, palm.y, radius * 0.15, palm.x, palm.y, radius);
      grad.addColorStop(
        0,
        isLightMode ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.24)'
      );
      grad.addColorStop(
        1,
        isLightMode ? 'rgba(15, 23, 42, 0.04)' : 'rgba(255, 255, 255, 0.04)'
      );
      ctx.beginPath();
      ctx.arc(palm.x, palm.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = isLightMode
        ? 'rgba(245, 158, 11, 0.85)'
        : 'rgba(251, 191, 36, 0.9)';
      ctx.lineWidth = 2.25;
      ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Subtle center crosshair
      ctx.beginPath();
      ctx.moveTo(palm.x - 6, palm.y);
      ctx.lineTo(palm.x + 6, palm.y);
      ctx.moveTo(palm.x, palm.y - 6);
      ctx.lineTo(palm.x, palm.y + 6);
      ctx.strokeStyle = isLightMode ? 'rgba(15,23,42,0.5)' : 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    };

    const drawFistCountdown = (
      ctx: CanvasRenderingContext2D,
      center: Point,
      progress: number,
      isLightMode: boolean
    ) => {
      ctx.save();
      const radius = 50;
      ctx.beginPath();
      ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = isLightMode
        ? 'rgba(244, 63, 94, 0.12)'
        : 'rgba(244, 63, 94, 0.18)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = isLightMode
        ? 'rgba(15, 23, 42, 0.15)'
        : 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(
        center.x,
        center.y,
        radius,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * Math.min(1, progress)
      );
      ctx.strokeStyle = '#F43F5E';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isLightMode ? '#881337' : '#FFE4E6';
      const remaining = Math.max(0, ((1 - progress) * FIST_CLEAR_DURATION_MS) / 1000);
      ctx.fillText(`Clear ${remaining.toFixed(1)}s`, center.x, center.y);
      ctx.restore();
    };

    const drawMoveHighlight = (ctx: CanvasRenderingContext2D) => {
      const ms = moveStateRef.current;
      if (!ms.active || ms.targetIds.size === 0) return;

      const selected = strokesRef.current.filter((s) => ms.targetIds.has(s.id));
      if (selected.length === 0) return;

      const bounds =
        selected.length === 1
          ? getStrokeBounds(selected[0])
          : getAllStrokesBounds(selected);

      if (!bounds) return;

      ctx.save();
      const pad = 10;
      const x = bounds.minX - pad;
      const y = bounds.minY - pad;
      const w = bounds.width + pad * 2;
      const h = bounds.height + pad * 2;

      ctx.strokeStyle = 'rgba(6, 182, 212, 0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 12);
      ctx.stroke();
      ctx.setLineDash([]);

      // Subtle glow ring at grab point
      if (ms.lastPoint) {
        ctx.beginPath();
        ctx.arc(ms.lastPoint.x, ms.lastPoint.y, 24, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(6, 182, 212, 0.55)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    };

    const frame = (now: number) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const video = videoRef.current;
      const landmarker = handLandmarkerRef.current;
      const isLightMode = canvasModeRef.current === 'light';

      // Periodic dim-lighting check (every 1.4s)
      if (
        video &&
        video.readyState >= 2 &&
        now - lastLuminanceCheck > 1400
      ) {
        lastLuminanceCheck = now;
        if (!luminanceCanvasRef.current) {
          luminanceCanvasRef.current = document.createElement('canvas');
        }
        const lum = estimateVideoLuminance(video, luminanceCanvasRef.current);
        if (lum !== null) {
          const isDim = lum < LOW_LIGHT_THRESHOLD;
          if (isDim !== prevUiLowLight) {
            prevUiLowLight = isDim;
            setLowLight(isDim);
          }
        }
      }

      // 1. Hand detection loop (only runs when a fresh video frame arrives)
      let handPresentThisFrame = false;
      if (
        video &&
        landmarker &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        video.currentTime !== lastVideoTimeRef.current
      ) {
        lastVideoTimeRef.current = video.currentTime;
        const result = landmarker.detectForVideo(video, now);

        if (result.landmarks && result.landmarks.length > 0) {
          const rawLms = result.landmarks[0];
          handPresentThisFrame = true;
          lastHandSeenAtRef.current = now;

          // Project all 21 landmarks to mirrored viewport coords with light smoothing
          const mapped = rawLms.map((lm) =>
            mapLandmarkToViewport(lm, video.videoWidth, video.videoHeight, w, h)
          );
          if (!smoothedLandmarksRef.current) {
            smoothedLandmarksRef.current = mapped;
          } else {
            smoothedLandmarksRef.current = mapped.map((pt, idx) =>
              smoothPoint(smoothedLandmarksRef.current![idx], pt, 0.42, 0.78, 42)
            );
          }

          const rawIndex = mapped[8];
          const rawPalm = {
            x: (mapped[0].x + mapped[5].x + mapped[9].x + mapped[13].x + mapped[17].x) / 5,
            y: (mapped[0].y + mapped[5].y + mapped[9].y + mapped[13].y + mapped[17].y) / 5,
          };
          const rawThumb = mapped[4];
          const pinchMid = {
            x: (rawThumb.x + rawIndex.x) * 0.5,
            y: (rawThumb.y + rawIndex.y) * 0.5,
          };

          const classification = classifyHandGesture(
            rawLms,
            stableGestureRef.current,
            w,
            h
          );
          rawGestureRef.current = classification.gesture;
          eraserRadiusPx = Math.max(44, Math.min(86, classification.palmSizePx * 0.52));

          // Temporal debounce so transient frames don't trigger accidental strokes/clears
          if (classification.gesture === candidateGestureRef.current) {
            candidateFramesRef.current += 1;
          } else {
            candidateGestureRef.current = classification.gesture;
            candidateFramesRef.current = 1;
          }
          if (
            candidateFramesRef.current >= GESTURE_DEBOUNCE_FRAMES ||
            (classification.gesture === 'move' && stableGestureRef.current === 'move')
          ) {
            stableGestureRef.current = classification.gesture;
          }

          // Smooth primary tracking point depending on active gesture
          const targetCursor =
            stableGestureRef.current === 'move' ? pinchMid : rawIndex;
          smoothedIndexRef.current = smoothPoint(
            smoothedIndexRef.current,
            targetCursor,
            0.28,
            0.74,
            34
          );
          smoothedPalmRef.current = smoothPoint(
            smoothedPalmRef.current,
            rawPalm,
            0.32,
            0.72,
            40
          );
        }
      }

      // Allow short grace window (280ms) before marking hand lost to avoid flicker
      const isHandActive =
        handPresentThisFrame ||
        (lastHandSeenAtRef.current > 0 && now - lastHandSeenAtRef.current < 280);

      if (!isHandActive) {
        if (prevUiHandDetected) {
          prevUiHandDetected = false;
          setHandDetected(false);
        }
        if (prevUiGesture !== 'none') {
          prevUiGesture = 'none';
          setDetectedGesture('none');
        }
        if (prevUiFistProgress !== 0) {
          prevUiFistProgress = 0;
          setFistUiProgress(0);
        }
        smoothedIndexRef.current = null;
        smoothedPalmRef.current = null;
        smoothedLandmarksRef.current = null;
        stableGestureRef.current = 'none';
        candidateGestureRef.current = 'none';
        candidateFramesRef.current = 0;
        fistStateRef.current = { startedAt: null, completedForHold: false, center: null, progress: 0 };
        resetDwell();
        if (!pointerStateRef.current.active) {
          finalizeActiveStroke();
          finishEraseSession();
          if (moveStateRef.current.source === 'hand') {
            finishMoveSession();
          }
        }
      } else {
        if (!prevUiHandDetected) {
          prevUiHandDetected = true;
          setHandDetected(true);
        }
        const g = stableGestureRef.current;
        if (g !== prevUiGesture) {
          prevUiGesture = g;
          setDetectedGesture(g);
        }

        const cursor = smoothedIndexRef.current;
        const palm = smoothedPalmRef.current;

        // 2. Execute gesture behaviors when user isn't actively dragging with mouse/touch
        if (!pointerStateRef.current.active && cursor) {
          // A. Hover dwell-to-click over floating Air Toolbar / HUD buttons
          if (g === 'hover') {
            finalizeActiveStroke();
            finishEraseSession();
            if (moveStateRef.current.source === 'hand') finishMoveSession();
            fistStateRef.current = { startedAt: null, completedForHold: false, center: null, progress: 0 };

            const hitEl = document
              .elementFromPoint(cursor.x, cursor.y)
              ?.closest<HTMLElement>('[data-air-button]');
            const airId = hitEl?.getAttribute('data-air-button') ?? null;
            const isDisabled =
              hitEl instanceof HTMLButtonElement && hitEl.disabled;

            if (airId && !isDisabled) {
              if (dwellRef.current.targetId !== airId) {
                dwellRef.current = {
                  targetId: airId,
                  startedAt: now,
                  progress: 0,
                  lockedAfterClick: false,
                  cursor,
                };
                if (prevUiHoveredId !== airId) {
                  prevUiHoveredId = airId;
                  setHoveredAirId(airId);
                }
              } else if (!dwellRef.current.lockedAfterClick) {
                const elapsed = now - dwellRef.current.startedAt;
                const progress = Math.min(1, elapsed / DWELL_DURATION_MS);
                dwellRef.current.progress = progress;
                if (progress >= 1) {
                  dwellRef.current.lockedAfterClick = true;
                  executeAirButton(airId);
                }
              }
            } else {
              resetDwell();
            }
          } else {
            resetDwell();
          }

          // B. Closed Fist held 1.5s -> Select All & Delete
          if (g === 'fist' && palm) {
            finalizeActiveStroke();
            finishEraseSession();
            if (moveStateRef.current.source === 'hand') finishMoveSession();

            const fs = fistStateRef.current;
            fs.center = palm;
            if (fs.startedAt === null) {
              fs.startedAt = now;
              fs.completedForHold = false;
            }
            if (!fs.completedForHold) {
              const progress = Math.min(1, (now - fs.startedAt) / FIST_CLEAR_DURATION_MS);
              fs.progress = progress;
              const quantized = Math.round(progress * 20) / 20;
              if (quantized !== prevUiFistProgress) {
                prevUiFistProgress = quantized;
                setFistUiProgress(quantized);
              }
              if (progress >= 1) {
                fs.completedForHold = true;
                if (strokesRef.current.length > 0) {
                  handleClearAll(true);
                }
              }
            }
          } else {
            fistStateRef.current = { startedAt: null, completedForHold: false, center: null, progress: 0 };
            if (prevUiFistProgress !== 0) {
              prevUiFistProgress = 0;
              setFistUiProgress(0);
            }
          }

          // C. Open Palm -> Circular Area Eraser
          if (g === 'erase' && palm) {
            finalizeActiveStroke();
            if (moveStateRef.current.source === 'hand') finishMoveSession();

            if (!eraseSessionRef.current.active) {
              eraseSessionRef.current = {
                active: true,
                changed: false,
                initialSnapshot: cloneStrokes(strokesRef.current),
              };
            }
            const { nextStrokes, changed } = eraseFromStrokes(
              strokesRef.current,
              palm,
              eraserRadiusPx
            );
            if (changed) {
              strokesRef.current = nextStrokes;
              eraseSessionRef.current.changed = true;
              strokesDirtyRef.current = true;
              setStrokeCount(nextStrokes.length);
            }
          } else if (g !== 'draw' || activeToolRef.current !== 'eraser') {
            finishEraseSession();
          }

          // D. Pinch -> Move / Drag nearest stroke (or whole drawing near center)
          if (g === 'move') {
            finalizeActiveStroke();
            if (!moveStateRef.current.active) {
              const target = findMoveTarget(strokesRef.current, cursor, 36);
              if (target) {
                moveStateRef.current = {
                  active: true,
                  source: 'hand',
                  targetIds: new Set(target.ids),
                  isGroup: target.isGroup,
                  lastPoint: { x: cursor.x, y: cursor.y },
                  snapshotSaved: false,
                };
                strokesDirtyRef.current = true;
              }
            } else if (moveStateRef.current.source === 'hand' && moveStateRef.current.lastPoint) {
              const dx = cursor.x - moveStateRef.current.lastPoint.x;
              const dy = cursor.y - moveStateRef.current.lastPoint.y;
              if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
                if (!moveStateRef.current.snapshotSaved) {
                  pushUndoSnapshot(strokesRef.current);
                  moveStateRef.current.snapshotSaved = true;
                }
                strokesRef.current = translateStrokes(
                  strokesRef.current,
                  moveStateRef.current.targetIds,
                  dx,
                  dy
                );
                moveStateRef.current.lastPoint = { x: cursor.x, y: cursor.y };
                strokesDirtyRef.current = true;
              }
            }
          } else if (
            moveStateRef.current.source === 'hand' &&
            !(g === 'draw' && activeToolRef.current === 'move')
          ) {
            finishMoveSession();
          }

          // E. Index Finger UP -> Draws (or follows active toolbar tool if Eraser/Move is selected)
          if (g === 'draw') {
            const overToolbar = Boolean(
              document.elementFromPoint(cursor.x, cursor.y)?.closest('header')
            );
            const tool = activeToolRef.current;

            if (tool === 'pen') {
              if (!activeStrokeRef.current && !overToolbar) {
                activeStrokeRef.current = {
                  id: createStrokeId(),
                  points: [{ x: cursor.x, y: cursor.y }],
                  color: activeColorRef.current,
                  width: brushWidthRef.current,
                };
                strokesDirtyRef.current = true;
              } else if (activeStrokeRef.current) {
                const pts = activeStrokeRef.current.points;
                const last = pts[pts.length - 1];
                if (Math.hypot(cursor.x - last.x, cursor.y - last.y) >= 2.2) {
                  pts.push({ x: cursor.x, y: cursor.y });
                  strokesDirtyRef.current = true;
                }
              }
            } else if (tool === 'eraser') {
              finalizeActiveStroke();
              if (!eraseSessionRef.current.active) {
                eraseSessionRef.current = {
                  active: true,
                  changed: false,
                  initialSnapshot: cloneStrokes(strokesRef.current),
                };
              }
              const r = Math.max(22, brushWidthRef.current * 2.4);
              const { nextStrokes, changed } = eraseFromStrokes(strokesRef.current, cursor, r);
              if (changed) {
                strokesRef.current = nextStrokes;
                eraseSessionRef.current.changed = true;
                strokesDirtyRef.current = true;
                setStrokeCount(nextStrokes.length);
              }
            } else if (tool === 'move') {
              finalizeActiveStroke();
              if (!moveStateRef.current.active) {
                const target = findMoveTarget(strokesRef.current, cursor, 36);
                if (target) {
                  moveStateRef.current = {
                    active: true,
                    source: 'hand',
                    targetIds: new Set(target.ids),
                    isGroup: target.isGroup,
                    lastPoint: { x: cursor.x, y: cursor.y },
                    snapshotSaved: false,
                  };
                }
              } else if (moveStateRef.current.source === 'hand' && moveStateRef.current.lastPoint) {
                const dx = cursor.x - moveStateRef.current.lastPoint.x;
                const dy = cursor.y - moveStateRef.current.lastPoint.y;
                if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
                  if (!moveStateRef.current.snapshotSaved) {
                    pushUndoSnapshot(strokesRef.current);
                    moveStateRef.current.snapshotSaved = true;
                  }
                  strokesRef.current = translateStrokes(
                    strokesRef.current,
                    moveStateRef.current.targetIds,
                    dx,
                    dy
                  );
                  moveStateRef.current.lastPoint = { x: cursor.x, y: cursor.y };
                  strokesDirtyRef.current = true;
                }
              }
            }
          } else {
            finalizeActiveStroke();
          }
        }
      }

      // 3. Render committed + active strokes on main canvas (only when dirty)
      const drawCanvas = drawCanvasRef.current;
      if (drawCanvas && strokesDirtyRef.current) {
        const ctx = drawCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          const highlightedIds = moveStateRef.current.active
            ? moveStateRef.current.targetIds
            : null;
          for (const stroke of strokesRef.current) {
            renderStroke(ctx, stroke, {
              highlight: Boolean(highlightedIds?.has(stroke.id)),
            });
          }
          if (activeStrokeRef.current) {
            renderStroke(ctx, activeStrokeRef.current);
          }
        }
        strokesDirtyRef.current = false;
      }

      // 4. Render ephemeral overlay canvas (hand skeleton, reticle, eraser, move box, fist ring)
      const overlayCanvas = overlayCanvasRef.current;
      if (overlayCanvas) {
        const ctx = overlayCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);

          // Highlight grabbed stroke(s) during move
          drawMoveHighlight(ctx);

          // Highlight all strokes as selected while holding closed fist to clear
          if (
            isHandActive &&
            stableGestureRef.current === 'fist' &&
            fistStateRef.current.progress > 0 &&
            !fistStateRef.current.completedForHold &&
            strokesRef.current.length > 0
          ) {
            const allBounds = getAllStrokesBounds(strokesRef.current);
            if (allBounds) {
              const pad = 12;
              ctx.save();
              ctx.fillStyle = `rgba(244, 63, 94, ${0.06 + fistStateRef.current.progress * 0.1})`;
              ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
              ctx.lineWidth = 2;
              ctx.setLineDash([7, 5]);
              ctx.beginPath();
              ctx.roundRect(
                allBounds.minX - pad,
                allBounds.minY - pad,
                allBounds.width + pad * 2,
                allBounds.height + pad * 2,
                14
              );
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            }
          }

          if (isHandActive && smoothedLandmarksRef.current) {
            const g = stableGestureRef.current;
            const shouldShowSkeleton =
              canvasModeRef.current === 'dark' ||
              canvasModeRef.current === 'light' ||
              showArSkeletonRef.current;

            if (shouldShowSkeleton) {
              drawHandSkeleton(ctx, smoothedLandmarksRef.current, isLightMode, g);
            }

            if (g === 'erase' && smoothedPalmRef.current) {
              drawPalmEraser(ctx, smoothedPalmRef.current, eraserRadiusPx, isLightMode);
            } else if (g === 'fist' && fistStateRef.current.center && fistStateRef.current.progress > 0 && !fistStateRef.current.completedForHold) {
              drawFistCountdown(ctx, fistStateRef.current.center, fistStateRef.current.progress, isLightMode);
            } else if (smoothedIndexRef.current && g !== 'fist') {
              drawCursorReticle(ctx, smoothedIndexRef.current, g, isLightMode);
            }
          }

          // Pointer eraser indicator while dragging mouse/touch in Eraser tool mode
          if (
            pointerStateRef.current.active &&
            pointerStateRef.current.pos &&
            activeToolRef.current === 'eraser'
          ) {
            const r = Math.max(22, brushWidthRef.current * 2.4);
            drawPalmEraser(ctx, pointerStateRef.current.pos, r, isLightMode);
          }
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [
    executeAirButton,
    finalizeActiveStroke,
    finishEraseSession,
    finishMoveSession,
    handleClearAll,
    pushUndoSnapshot,
  ]);

  // Pointer (mouse / touch) handlers so the app is also effortless without a webcam
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt: Point = { x: e.clientX, y: e.clientY };
    pointerStateRef.current = { active: true, pointerId: e.pointerId, pos: pt };

    const tool = activeToolRef.current;
    if (tool === 'pen') {
      activeStrokeRef.current = {
        id: createStrokeId(),
        points: [pt],
        color: activeColorRef.current,
        width: brushWidthRef.current,
      };
      strokesDirtyRef.current = true;
    } else if (tool === 'eraser') {
      eraseSessionRef.current = {
        active: true,
        changed: false,
        initialSnapshot: cloneStrokes(strokesRef.current),
      };
      const r = Math.max(22, brushWidthRef.current * 2.4);
      const { nextStrokes, changed } = eraseFromStrokes(strokesRef.current, pt, r);
      if (changed) {
        strokesRef.current = nextStrokes;
        eraseSessionRef.current.changed = true;
        strokesDirtyRef.current = true;
        setStrokeCount(nextStrokes.length);
      }
    } else if (tool === 'move') {
      const target = findMoveTarget(strokesRef.current, pt, 30);
      if (target) {
        moveStateRef.current = {
          active: true,
          source: 'pointer',
          targetIds: new Set(target.ids),
          isGroup: target.isGroup,
          lastPoint: pt,
          snapshotSaved: false,
        };
        strokesDirtyRef.current = true;
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointerStateRef.current.active || pointerStateRef.current.pointerId !== e.pointerId) {
      return;
    }
    const pt: Point = { x: e.clientX, y: e.clientY };
    pointerStateRef.current.pos = pt;

    const tool = activeToolRef.current;
    if (tool === 'pen' && activeStrokeRef.current) {
      const pts = activeStrokeRef.current.points;
      const last = pts[pts.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.8) {
        pts.push(pt);
        strokesDirtyRef.current = true;
      }
    } else if (tool === 'eraser') {
      const r = Math.max(22, brushWidthRef.current * 2.4);
      const { nextStrokes, changed } = eraseFromStrokes(strokesRef.current, pt, r);
      if (changed) {
        strokesRef.current = nextStrokes;
        eraseSessionRef.current.changed = true;
        strokesDirtyRef.current = true;
        setStrokeCount(nextStrokes.length);
      }
    } else if (tool === 'move' && moveStateRef.current.active && moveStateRef.current.lastPoint) {
      const dx = pt.x - moveStateRef.current.lastPoint.x;
      const dy = pt.y - moveStateRef.current.lastPoint.y;
      if (Math.abs(dx) > 0.2 || Math.abs(dy) > 0.2) {
        if (!moveStateRef.current.snapshotSaved) {
          pushUndoSnapshot(strokesRef.current);
          moveStateRef.current.snapshotSaved = true;
        }
        strokesRef.current = translateStrokes(
          strokesRef.current,
          moveStateRef.current.targetIds,
          dx,
          dy
        );
        moveStateRef.current.lastPoint = pt;
        strokesDirtyRef.current = true;
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointerStateRef.current.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    pointerStateRef.current = { active: false, pointerId: null, pos: null };
    finalizeActiveStroke();
    finishEraseSession();
    if (moveStateRef.current.source === 'pointer') {
      finishMoveSession();
    }
  };

  const handleChangeMode = (mode: CanvasMode) => {
    setCanvasMode(mode);
    // Keep default drawing color visible when toggling to light/dark boards if user hasn't picked another
    if (mode === 'light' && activeColor.toLowerCase() === '#ffffff') {
      setActiveColor('#111827');
    } else if (mode === 'dark' && activeColor.toLowerCase() === '#111827') {
      setActiveColor('#FFFFFF');
    }
  };

  const canvasCursorClass =
    activeTool === 'move'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'eraser'
        ? 'cursor-cell'
        : 'cursor-crosshair';

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0b0f17]">
      {/* Layer 1: Live mirrored webcam video (always mounted so MediaPipe works in Dark/Light board modes too) */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        aria-hidden="true"
        className={`fixed inset-0 h-full w-full -scale-x-100 object-cover transition-opacity duration-200 ${
          canvasMode === 'ar' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Layer 2: Solid board backdrop for Dark / Light Board Modes */}
      {canvasMode === 'dark' && (
        <div className="dark-board-bg fixed inset-0 z-0" aria-hidden="true" />
      )}
      {canvasMode === 'light' && (
        <div className="light-board-bg fixed inset-0 z-0" aria-hidden="true" />
      )}

      {/* Subtle vignette scrim in AR mode to keep floating strokes & HUD crisp */}
      {canvasMode === 'ar' && (
        <div
          className="pointer-events-none fixed inset-0 z-1 bg-[radial-gradient(circle_at_center,transparent_58%,rgba(2,6,23,0.34)_100%)]"
          aria-hidden="true"
        />
      )}

      {/* Layer 3: Strokes Canvas (interactive for mouse/touch drawing) */}
      <canvas
        ref={drawCanvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        aria-label="AirCanvas drawing area"
        className={`fixed inset-0 z-10 h-full w-full ${canvasCursorClass}`}
      />

      {/* Layer 4: Ephemeral UI feedback canvas (skeleton, reticle, eraser ring, fist countdown) */}
      <canvas
        ref={overlayCanvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-15 h-full w-full"
      />

      {/* Clear All confirmation flash */}
      {flashKey > 0 && (
        <div
          key={flashKey}
          aria-hidden="true"
          className={`animate-flash-fade pointer-events-none fixed inset-0 z-25 ${
            canvasMode === 'light' ? 'bg-slate-900' : 'bg-white'
          }`}
        />
      )}

      {/* Floating Glassmorphic Air Toolbar */}
      <AirToolbar
        canvasMode={canvasMode}
        onChangeMode={handleChangeMode}
        activeTool={activeTool}
        onChangeTool={setActiveTool}
        activeColor={activeColor}
        onChangeColor={setActiveColor}
        brushSize={brushSize}
        onChangeBrushSize={setBrushSize}
        canUndo={canUndo}
        canRedo={canRedo}
        hasStrokes={strokeCount > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onClearAll={() => handleClearAll(true)}
        onExportPng={handleExportPng}
        hoveredAirId={hoveredAirId}
      />

      {/* Corner Status Badge, Dim Light Alert & Gesture Guide */}
      <GestureOverlayHUD
        canvasMode={canvasMode}
        handDetected={handDetected}
        gesture={detectedGesture}
        fistProgress={fistUiProgress}
        lowLight={lowLight}
        cameraReady={cameraStatus === 'ready'}
        showArSkeleton={showArSkeleton}
        onToggleArSkeleton={() => setShowArSkeleton((prev) => !prev)}
        strokeCount={strokeCount}
        hoveredAirId={hoveredAirId}
      />

      {/* Loading & Graceful Camera Error Overlay */}
      <CameraFallback
        status={cameraStatus}
        error={cameraError}
        canvasMode={canvasMode}
        dismissed={fallbackDismissed}
        onRetry={startCameraAndModel}
        onUseBoard={(mode) => {
          setCanvasMode(mode);
          setFallbackDismissed(true);
        }}
      />
    </main>
  );
}
