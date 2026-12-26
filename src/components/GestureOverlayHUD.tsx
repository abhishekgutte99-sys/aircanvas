import { useState } from 'react';
import {
  Eraser,
  Eye,
  EyeOff,
  Hand,
  HelpCircle,
  Move,
  Pen,
  Pointer,
  SunDim,
  Trash2,
  X,
} from 'lucide-react';
import type { CanvasMode, GestureType } from '../types/aircanvas';

interface GestureOverlayHUDProps {
  canvasMode: CanvasMode;
  handDetected: boolean;
  gesture: GestureType;
  fistProgress: number;
  lowLight: boolean;
  cameraReady: boolean;
  showArSkeleton: boolean;
  onToggleArSkeleton: () => void;
  strokeCount: number;
  hoveredAirId: string | null;
}

const GESTURE_META: Record<GestureType, { label: string }> = {
  draw: { label: 'Drawing' },
  hover: { label: 'Hovering' },
  erase: { label: 'Erasing' },
  move: { label: 'Moving' },
  fist: { label: 'Clearing...' },
  none: { label: 'Hand Ready' },
};

const GESTURE_GUIDE_ITEMS = [
  {
    gesture: 'Index finger up',
    action: 'Draw / write continuous stroke',
    icon: Pen,
  },
  {
    gesture: 'Index + middle (peace)',
    action: 'Hover & dwell 0.8s on toolbar',
    icon: Pointer,
  },
  {
    gesture: 'Open palm (5 fingers)',
    action: 'Circular area eraser',
    icon: Eraser,
  },
  {
    gesture: 'Pinch (thumb + index)',
    action: 'Grab & drag stroke or drawing',
    icon: Move,
  },
  {
    gesture: 'Closed fist (hold 1.5s)',
    action: 'Select all & clear canvas',
    icon: Trash2,
  },
];

export function GestureOverlayHUD({
  canvasMode,
  handDetected,
  gesture,
  fistProgress,
  lowLight,
  cameraReady,
  showArSkeleton,
  onToggleArSkeleton,
  strokeCount,
  hoveredAirId,
}: GestureOverlayHUDProps) {
  const [guideOpen, setGuideOpen] = useState(false);
  const isLight = canvasMode === 'light';

  const surfaceCls = isLight
    ? 'bg-white/82 text-slate-900 border-slate-900/12 shadow-[0_6px_24px_rgba(15,23,42,0.08)]'
    : 'bg-slate-950/65 text-white border-white/14 shadow-[0_6px_24px_rgba(0,0,0,0.34)]';

  const meta = GESTURE_META[gesture];

  const renderStatusIcon = () => {
    if (!handDetected) {
      return <Hand className="h-3.5 w-3.5 opacity-60" />;
    }
    switch (gesture) {
      case 'draw':
        return <Pen className={`h-3.5 w-3.5 ${isLight ? 'text-emerald-600' : 'text-emerald-400'}`} />;
      case 'hover':
        return <Pointer className={`h-3.5 w-3.5 ${isLight ? 'text-cyan-600' : 'text-cyan-400'}`} />;
      case 'erase':
        return <Eraser className={`h-3.5 w-3.5 ${isLight ? 'text-amber-600' : 'text-amber-400'}`} />;
      case 'move':
        return <Move className={`h-3.5 w-3.5 ${isLight ? 'text-sky-600' : 'text-sky-400'}`} />;
      case 'fist':
        return <Trash2 className={`h-3.5 w-3.5 ${isLight ? 'text-rose-600' : 'text-rose-400'}`} />;
      default:
        return <Hand className={`h-3.5 w-3.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`} />;
    }
  };

  const statusText = handDetected
    ? gesture === 'fist' && fistProgress > 0
      ? `Clearing ${Math.min(100, Math.round(fistProgress * 100))}%`
      : meta.label
    : cameraReady
      ? 'No hand detected'
      : 'Mouse / Touch ready';

  return (
    <>
      {/* Bottom-left Status Badge (requested by user) */}
      <div className="pointer-events-none fixed bottom-4 left-4 z-30 flex items-center gap-2">
        <div
          className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-xl transition-colors duration-200 ${surfaceCls}`}
          role="status"
          aria-live="polite"
        >
          {renderStatusIcon()}
          <span className="whitespace-nowrap">{statusText}</span>
          {strokeCount > 0 && (
            <>
              <span
                className={`text-[10px] ${isLight ? 'text-slate-400' : 'text-white/30'}`}
                aria-hidden="true"
              >
                ·
              </span>
              <span
                className={`font-mono-tabular whitespace-nowrap text-[11px] ${
                  isLight ? 'text-slate-500' : 'text-slate-300'
                }`}
              >
                {strokeCount} {strokeCount === 1 ? 'stroke' : 'strokes'}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Bottom-center Dim Lighting Warning */}
      {lowLight && cameraReady && canvasMode === 'ar' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-16 z-30 flex justify-center px-4 sm:bottom-4">
          <div className="flex items-center gap-2 rounded-full border border-amber-400/30 bg-slate-950/80 px-3.5 py-1.5 text-xs text-amber-200 backdrop-blur-md">
            <SunDim className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>Lighting looks dim — brighter light improves hand tracking</span>
          </div>
        </div>
      )}

      {/* Bottom-right Controls: Skeleton toggle (AR mode) & Gesture Guide */}
      <div className="pointer-events-auto fixed bottom-4 right-4 z-30 flex items-center gap-2">
        {canvasMode === 'ar' && cameraReady && (
          <button
            type="button"
            data-air-button="action:toggle-skeleton"
            onClick={onToggleArSkeleton}
            title={showArSkeleton ? 'Hide hand skeleton' : 'Show hand skeleton'}
            aria-pressed={showArSkeleton}
            className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium backdrop-blur-xl transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${surfaceCls} ${
              hoveredAirId === 'action:toggle-skeleton' ? 'scale-105 ring-2 ring-cyan-400' : ''
            }`}
          >
            {showArSkeleton ? (
              <Eye className="h-3.5 w-3.5 text-cyan-400" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 opacity-65" />
            )}
            <span className="hidden sm:inline whitespace-nowrap">Skeleton</span>
          </button>
        )}

        <button
          type="button"
          data-air-button="action:toggle-guide"
          onClick={() => setGuideOpen((prev) => !prev)}
          aria-expanded={guideOpen}
          aria-label="Toggle gesture guide"
          className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium backdrop-blur-xl transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${surfaceCls} ${
            hoveredAirId === 'action:toggle-guide' ? 'scale-105 ring-2 ring-cyan-400' : ''
          }`}
        >
          {guideOpen ? (
            <X className="h-3.5 w-3.5" />
          ) : (
            <HelpCircle className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline whitespace-nowrap">Gestures</span>
        </button>
      </div>

      {/* Collapsible Gesture Cheat Sheet */}
      {guideOpen && (
        <aside
          className={`pointer-events-auto fixed bottom-16 right-4 z-30 w-72 rounded-2xl border p-4 backdrop-blur-xl transition-all duration-200 ${surfaceCls}`}
          aria-label="Hand gesture controls"
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold">Hand Gestures</h2>
            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              aria-label="Close gesture guide"
              className={`rounded-md p-1 cursor-pointer transition-colors ${
                isLight ? 'hover:bg-slate-900/10' : 'hover:bg-white/10'
              }`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <ul className="space-y-2.5">
            {GESTURE_GUIDE_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.gesture} className="flex items-start gap-2.5">
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                      isLight ? 'bg-slate-900/8 text-slate-800' : 'bg-white/12 text-cyan-300'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 leading-snug">
                    <div className="text-xs font-semibold">{item.gesture}</div>
                    <div
                      className={`text-[11px] ${
                        isLight ? 'text-slate-600' : 'text-slate-300'
                      }`}
                    >
                      {item.action}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <p
            className={`mt-3 border-t pt-2.5 text-[11px] leading-relaxed ${
              isLight
                ? 'border-slate-900/10 text-slate-500'
                : 'border-white/10 text-slate-400'
            }`}
          >
            You can also draw, erase, and move directly with a mouse or touch anytime.
          </p>
        </aside>
      )}
    </>
  );
}
