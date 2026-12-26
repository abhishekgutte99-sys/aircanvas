import { CameraOff, Loader2, RefreshCw, Video } from 'lucide-react';
import type { CameraError, CameraStatus, CanvasMode } from '../types/aircanvas';

interface CameraFallbackProps {
  status: CameraStatus;
  error: CameraError | null;
  canvasMode: CanvasMode;
  dismissed: boolean;
  onRetry: () => void;
  onUseBoard: (mode: CanvasMode) => void;
}

export function CameraFallback({
  status,
  error,
  canvasMode,
  dismissed,
  onRetry,
  onUseBoard,
}: CameraFallbackProps) {
  if (status === 'ready') return null;

  const isLight = canvasMode === 'light';

  // Loading indicator while webcam or MediaPipe initializes
  if (status === 'initializing' || status === 'loading-model') {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center p-6">
        <div
          className={`flex max-w-xs flex-col items-center gap-3 rounded-2xl border px-6 py-5 text-center backdrop-blur-xl ${
            isLight
              ? 'border-slate-900/10 bg-white/80 text-slate-900 shadow-lg'
              : 'border-white/14 bg-slate-950/72 text-white shadow-2xl'
          }`}
        >
          <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
          <div>
            <p className="font-display text-sm font-semibold">
              {status === 'initializing'
                ? 'Requesting camera access'
                : 'Loading hand tracking'}
            </p>
            <p
              className={`mt-1 text-xs leading-relaxed ${
                isLight ? 'text-slate-600' : 'text-slate-300'
              }`}
            >
              {status === 'initializing'
                ? 'Allow webcam permission to draw in the air with gestures.'
                : 'Preparing real-time finger detection on your device.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // User chose to draw on Dark/Light board without camera; keep canvas clear
  if (dismissed && canvasMode !== 'ar') return null;

  if (status === 'error' && error) {
    return (
      <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center p-6">
        <div
          className={`pointer-events-auto flex w-full max-w-sm flex-col items-center rounded-2xl border p-6 text-center backdrop-blur-xl ${
            isLight
              ? 'border-slate-900/12 bg-white/90 text-slate-900 shadow-xl'
              : 'border-white/14 bg-slate-950/82 text-white shadow-2xl'
          }`}
        >
          <div
            className={`mb-4 flex h-12 w-12 items-center justify-center rounded-2xl ${
              error.kind === 'permission-denied' || error.kind === 'no-camera'
                ? 'bg-rose-500/15 text-rose-400'
                : 'bg-amber-500/15 text-amber-400'
            }`}
          >
            {error.kind === 'no-camera' ? (
              <Video className="h-6 w-6" />
            ) : (
              <CameraOff className="h-6 w-6" />
            )}
          </div>

          <h2 className="font-display text-base font-semibold">{error.title}</h2>
          <p
            className={`mt-2 text-xs leading-relaxed ${
              isLight ? 'text-slate-600' : 'text-slate-300'
            }`}
          >
            {error.message}
          </p>

          <div className="mt-5 flex w-full flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onRetry}
              className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry Camera</span>
            </button>
            <button
              type="button"
              onClick={() => onUseBoard(canvasMode === 'light' ? 'light' : 'dark')}
              className={`flex flex-1 cursor-pointer items-center justify-center rounded-xl border px-4 py-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                isLight
                  ? 'border-slate-900/15 bg-slate-900/5 text-slate-900 hover:bg-slate-900/10'
                  : 'border-white/15 bg-white/8 text-white hover:bg-white/14'
              }`}
            >
              Draw on Board
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
