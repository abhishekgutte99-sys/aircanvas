import { useRef } from 'react';
import {
  Camera,
  Download,
  Eraser,
  Moon,
  Move,
  Pen,
  Pipette,
  Redo2,
  Sun,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  BRUSH_PRESETS,
  COLOR_PRESETS,
  type BrushSizeKey,
  type CanvasMode,
  type ToolMode,
} from '../types/aircanvas';

interface AirToolbarProps {
  canvasMode: CanvasMode;
  onChangeMode: (mode: CanvasMode) => void;
  activeTool: ToolMode;
  onChangeTool: (tool: ToolMode) => void;
  activeColor: string;
  onChangeColor: (color: string) => void;
  brushSize: BrushSizeKey;
  onChangeBrushSize: (size: BrushSizeKey) => void;
  canUndo: boolean;
  canRedo: boolean;
  hasStrokes: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClearAll: () => void;
  onExportPng: () => void;
  hoveredAirId: string | null;
}

export function AirToolbar({
  canvasMode,
  onChangeMode,
  activeTool,
  onChangeTool,
  activeColor,
  onChangeColor,
  brushSize,
  onChangeBrushSize,
  canUndo,
  canRedo,
  hasStrokes,
  onUndo,
  onRedo,
  onClearAll,
  onExportPng,
  hoveredAirId,
}: AirToolbarProps) {
  const colorInputRef = useRef<HTMLInputElement | null>(null);
  const isLight = canvasMode === 'light';
  const isCustomColor = !COLOR_PRESETS.some(
    (c) => c.value.toLowerCase() === activeColor.toLowerCase()
  );

  const surfaceCls = isLight
    ? 'bg-white/80 text-slate-900 border-slate-900/12 shadow-[0_8px_32px_rgba(15,23,42,0.10)]'
    : 'bg-slate-950/65 text-white border-white/14 shadow-[0_8px_32px_rgba(0,0,0,0.38)]';

  const dividerCls = isLight ? 'bg-slate-900/12' : 'bg-white/14';

  const iconBtnCls = (isActive: boolean, id: string, disabled = false) => {
    const isAirHover = hoveredAirId === id && !disabled;
    const base =
      'relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400';
    if (disabled) {
      return `${base} opacity-35 cursor-not-allowed ${isLight ? 'text-slate-600' : 'text-slate-400'}`;
    }
    if (isActive) {
      return `${base} bg-cyan-500 text-slate-950 shadow-sm ${isAirHover ? 'scale-110 ring-2 ring-cyan-300' : ''}`;
    }
    if (isAirHover) {
      return `${base} scale-110 ring-2 ring-cyan-400 ${isLight ? 'bg-slate-900/10 text-slate-950' : 'bg-white/20 text-white'}`;
    }
    return `${base} cursor-pointer ${isLight ? 'text-slate-700 hover:bg-slate-900/8 hover:text-slate-950' : 'text-slate-200 hover:bg-white/12 hover:text-white'}`;
  };

  const modeBtnCls = (mode: CanvasMode) => {
    const id = `mode:${mode}`;
    const isActive = canvasMode === mode;
    const isAirHover = hoveredAirId === id;
    return `relative flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
      isActive
        ? isLight
          ? 'bg-slate-900 text-white shadow-sm'
          : 'bg-white text-slate-950 shadow-sm'
        : isLight
          ? 'text-slate-600 hover:text-slate-950 hover:bg-slate-900/5'
          : 'text-slate-300 hover:text-white hover:bg-white/10'
    } ${isAirHover ? 'scale-105 ring-2 ring-cyan-400' : ''}`;
  };

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-30 flex justify-center px-3 pt-3 sm:px-4 sm:pt-4">
      <div
        className={`pointer-events-auto flex max-w-full items-center gap-2 overflow-x-auto no-scrollbar rounded-2xl border px-3 py-2 backdrop-blur-xl transition-colors duration-200 ${surfaceCls}`}
        role="toolbar"
        aria-label="AirCanvas drawing toolbar"
      >
        {/* Brand */}
        <span
          className={`font-display shrink-0 whitespace-nowrap pr-1 text-sm font-semibold tracking-tight ${
            isLight ? 'text-slate-900' : 'text-white'
          }`}
        >
          AirCanvas
        </span>

        <div className={`h-5 w-px shrink-0 ${dividerCls}`} aria-hidden="true" />

        {/* Color Palette */}
        <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label="Pen colors">
          {COLOR_PRESETS.map((preset) => {
            const id = `color:${preset.value}`;
            const selected =
              activeColor.toLowerCase() === preset.value.toLowerCase() &&
              activeTool === 'pen';
            const isAirHover = hoveredAirId === id;
            const needsOutline =
              preset.value === '#FFFFFF' || preset.value === '#111827';
            return (
              <button
                key={preset.id}
                type="button"
                data-air-button={id}
                onClick={() => {
                  onChangeColor(preset.value);
                  onChangeTool('pen');
                }}
                title={preset.name}
                aria-label={`Color ${preset.name}`}
                aria-pressed={selected}
                className={`relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  selected || isAirHover ? 'scale-115' : 'hover:scale-110'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full transition-all ${
                    selected
                      ? isLight
                        ? 'ring-2 ring-slate-900 ring-offset-2 ring-offset-white'
                        : 'ring-2 ring-white ring-offset-2 ring-offset-slate-950'
                      : isAirHover
                        ? 'ring-2 ring-cyan-400 ring-offset-1 ring-offset-transparent'
                        : needsOutline
                          ? isLight
                            ? 'ring-1 ring-slate-900/25'
                            : 'ring-1 ring-white/30'
                          : ''
                  }`}
                  style={{ backgroundColor: preset.value }}
                />
              </button>
            );
          })}

          {/* Custom Color Picker */}
          <label
            data-air-button="action:color-picker"
            title="Custom color"
            className={`relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 ${
              isCustomColor || hoveredAirId === 'action:color-picker'
                ? 'scale-110'
                : 'hover:scale-110'
            }`}
          >
            <input
              ref={colorInputRef}
              type="color"
              value={activeColor}
              onChange={(e) => {
                onChangeColor(e.target.value);
                onChangeTool('pen');
              }}
              aria-label="Custom color picker"
              className="sr-only"
            />
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                isCustomColor
                  ? isLight
                    ? 'ring-2 ring-slate-900 ring-offset-2 ring-offset-white border-transparent'
                    : 'ring-2 ring-white ring-offset-2 ring-offset-slate-950 border-transparent'
                  : isLight
                    ? 'border-slate-900/20 bg-gradient-to-tr from-rose-500 via-amber-400 to-cyan-400'
                    : 'border-white/30 bg-gradient-to-tr from-rose-500 via-amber-400 to-cyan-400'
              }`}
              style={isCustomColor ? { backgroundColor: activeColor } : undefined}
            >
              {!isCustomColor && (
                <Pipette className="h-2.5 w-2.5 text-slate-950 drop-shadow-[0_0_2px_rgba(255,255,255,0.9)]" />
              )}
            </span>
          </label>
        </div>

        <div className={`h-5 w-px shrink-0 ${dividerCls}`} aria-hidden="true" />

        {/* Brush Sizes */}
        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Brush size">
          {BRUSH_PRESETS.map((preset) => {
            const id = `brush:${preset.key}`;
            const selected = brushSize === preset.key;
            const isAirHover = hoveredAirId === id;
            return (
              <button
                key={preset.key}
                type="button"
                data-air-button={id}
                onClick={() => onChangeBrushSize(preset.key)}
                title={`${preset.label} brush (${preset.width}px)`}
                aria-label={`${preset.label} brush`}
                aria-pressed={selected}
                className={`relative flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                  selected
                    ? isLight
                      ? 'bg-slate-900/12 text-slate-950'
                      : 'bg-white/20 text-white'
                    : isLight
                      ? 'text-slate-600 hover:bg-slate-900/8'
                      : 'text-slate-300 hover:bg-white/10'
                } ${isAirHover ? 'scale-110 ring-2 ring-cyan-400' : ''}`}
              >
                <span
                  className={`block rounded-full ${
                    selected
                      ? isLight
                        ? 'bg-slate-950'
                        : 'bg-white'
                      : isLight
                        ? 'bg-slate-600'
                        : 'bg-slate-300'
                  }`}
                  style={{ width: preset.dotSize, height: preset.dotSize }}
                />
              </button>
            );
          })}
        </div>

        <div className={`h-5 w-px shrink-0 ${dividerCls}`} aria-hidden="true" />

        {/* Tools */}
        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Drawing tools">
          <button
            type="button"
            data-air-button="tool:pen"
            onClick={() => onChangeTool('pen')}
            title="Pen (P)"
            aria-label="Pen tool"
            aria-pressed={activeTool === 'pen'}
            className={iconBtnCls(activeTool === 'pen', 'tool:pen')}
          >
            <Pen className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-air-button="tool:eraser"
            onClick={() => onChangeTool('eraser')}
            title="Eraser (E)"
            aria-label="Eraser tool"
            aria-pressed={activeTool === 'eraser'}
            className={iconBtnCls(activeTool === 'eraser', 'tool:eraser')}
          >
            <Eraser className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-air-button="tool:move"
            onClick={() => onChangeTool('move')}
            title="Move / Drag (M)"
            aria-label="Move tool"
            aria-pressed={activeTool === 'move'}
            className={iconBtnCls(activeTool === 'move', 'tool:move')}
          >
            <Move className="h-4 w-4" />
          </button>
        </div>

        <div className={`h-5 w-px shrink-0 ${dividerCls}`} aria-hidden="true" />

        {/* History & Actions */}
        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Canvas actions">
          <button
            type="button"
            data-air-button="action:undo"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className={iconBtnCls(false, 'action:undo', !canUndo)}
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-air-button="action:redo"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            className={iconBtnCls(false, 'action:redo', !canRedo)}
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-air-button="action:clear"
            onClick={onClearAll}
            disabled={!hasStrokes}
            title="Clear All"
            aria-label="Clear all strokes"
            className={iconBtnCls(false, 'action:clear', !hasStrokes)}
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-air-button="action:export"
            onClick={onExportPng}
            disabled={!hasStrokes}
            title="Save / Export PNG"
            aria-label="Export PNG"
            className={`relative flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
              !hasStrokes
                ? `opacity-35 cursor-not-allowed ${isLight ? 'text-slate-600' : 'text-slate-400'}`
                : hoveredAirId === 'action:export'
                  ? 'scale-105 bg-cyan-500 text-slate-950 ring-2 ring-cyan-300 cursor-pointer'
                  : isLight
                    ? 'bg-slate-900 text-white hover:bg-slate-800 cursor-pointer'
                    : 'bg-white/14 text-white hover:bg-white/22 cursor-pointer'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Save PNG</span>
          </button>
        </div>

        <div className={`h-5 w-px shrink-0 ${dividerCls}`} aria-hidden="true" />

        {/* Display Mode Switcher */}
        <div
          className={`flex shrink-0 items-center gap-0.5 rounded-lg p-0.5 ${
            isLight ? 'bg-slate-900/6' : 'bg-white/8'
          }`}
          role="group"
          aria-label="Canvas mode"
        >
          <button
            type="button"
            data-air-button="mode:ar"
            onClick={() => onChangeMode('ar')}
            aria-pressed={canvasMode === 'ar'}
            className={modeBtnCls('ar')}
            title="AR Camera Mode"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>AR</span>
          </button>
          <button
            type="button"
            data-air-button="mode:dark"
            onClick={() => onChangeMode('dark')}
            aria-pressed={canvasMode === 'dark'}
            className={modeBtnCls('dark')}
            title="Dark Board Mode"
          >
            <Moon className="h-3.5 w-3.5" />
            <span>Dark</span>
          </button>
          <button
            type="button"
            data-air-button="mode:light"
            onClick={() => onChangeMode('light')}
            aria-pressed={canvasMode === 'light'}
            className={modeBtnCls('light')}
            title="Light Board Mode"
          >
            <Sun className="h-3.5 w-3.5" />
            <span>Light</span>
          </button>
        </div>
      </div>
    </header>
  );
}
