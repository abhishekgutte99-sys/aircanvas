export interface Point {
  x: number;
  y: number;
}

export interface Stroke {
  id: string;
  points: Point[];
  color: string;
  width: number;
}

export type ToolMode = 'pen' | 'eraser' | 'move';

export type CanvasMode = 'ar' | 'dark' | 'light';

export type GestureType = 'none' | 'draw' | 'hover' | 'erase' | 'move' | 'fist';

export type BrushSizeKey = 'thin' | 'medium' | 'thick';

export interface ColorPreset {
  id: string;
  name: string;
  value: string;
}

export interface BrushPreset {
  key: BrushSizeKey;
  label: string;
  width: number;
  dotSize: number;
}

export const COLOR_PRESETS: ColorPreset[] = [
  { id: 'red', name: 'Red', value: '#EF4444' },
  { id: 'white', name: 'White', value: '#FFFFFF' },
  { id: 'black', name: 'Black', value: '#111827' },
  { id: 'cyan', name: 'Neon Cyan', value: '#06B6D4' },
  { id: 'blue', name: 'Electric Blue', value: '#3B82F6' },
  { id: 'emerald', name: 'Emerald Green', value: '#10B981' },
  { id: 'yellow', name: 'Yellow', value: '#FACC15' },
];

export const BRUSH_PRESETS: BrushPreset[] = [
  { key: 'thin', label: 'Thin', width: 4, dotSize: 6 },
  { key: 'medium', label: 'Medium', width: 8, dotSize: 10 },
  { key: 'thick', label: 'Thick', width: 15, dotSize: 15 },
];

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

export type CameraStatus =
  | 'initializing'
  | 'loading-model'
  | 'ready'
  | 'error';

export type CameraErrorKind =
  | 'permission-denied'
  | 'no-camera'
  | 'model-failed'
  | 'unknown';

export interface CameraError {
  kind: CameraErrorKind;
  title: string;
  message: string;
}

export interface DwellTarget {
  id: string;
  progress: number;
  x: number;
  y: number;
}

export interface HandFrameState {
  detected: boolean;
  gesture: GestureType;
  cursor: Point | null;
  palmCenter: Point | null;
  landmarks: Point[] | null;
  fistCenter: Point | null;
  fistProgress: number;
  pinchDistance: number;
  eraserRadius: number;
}
