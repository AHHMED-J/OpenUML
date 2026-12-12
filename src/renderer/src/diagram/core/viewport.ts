/**
 * Grid snapping, zoom and the diagram ↔ screen transform (spec 03 §1.7).
 *
 * Transform: `screen = (diagram + origin) × zoom`, where `origin` is the scroll offset and is
 * clamped to ≤ 0 so the view never scrolls above or left of diagram (0, 0).
 */
import { inflateRect, unionRects, type Point, type Rect } from './geometry'
import { EXPORT, GRID, ZOOM } from './style'

export type SnapMode = 'round' | 'floor'

/**
 * Snaps a coordinate to a multiple of `gridSize`. OpenUML rounds by default; `'floor'`
 * reproduces the reference's truncation (`x − (x mod g)`, toward −∞ for negatives).
 * A grid size ≤ 1 disables snapping.
 */
export function snap(value: number, gridSize: number = GRID.size, mode: SnapMode = 'round'): number {
  if (!(gridSize > 1)) return value
  const q = value / gridSize
  const n = mode === 'round' ? Math.round(q) : Math.floor(q)
  return n * gridSize + 0 // `+ 0` turns -0 into 0
}

export function snapPoint(p: Point, gridSize: number = GRID.size, mode: SnapMode = 'round'): Point {
  return { x: snap(p.x, gridSize, mode), y: snap(p.y, gridSize, mode) }
}

/**
 * Snapping with a dead zone for drags: when the proposed coordinate is less than one grid cell
 * away from the original, the original coordinate is kept (so tiny drags do not jump).
 */
export function snapWithDeadZone(
  original: number,
  proposed: number,
  gridSize: number = GRID.size,
  mode: SnapMode = 'round'
): number {
  if (Math.abs(proposed - original) < gridSize) return original
  return snap(proposed, gridSize, mode)
}

// ---------------------------------------------------------------------------
// Zoom
// ---------------------------------------------------------------------------

export interface ZoomLimits {
  readonly min: number
  readonly max: number
}

const DEFAULT_LIMITS: ZoomLimits = { min: ZOOM.min, max: ZOOM.max }
let limits: ZoomLimits = DEFAULT_LIMITS

/** The zoom range of the diagram on screen: 10%-300%, or the wider one its type asks for. */
export function zoomLimits(): ZoomLimits {
  return limits
}

/** Sets the zoom range of the diagram on screen (`undefined` = the standard one). */
export function setZoomLimits(next: ZoomLimits | undefined): void {
  limits = next ?? DEFAULT_LIMITS
}

/** Clamps a zoom factor to the zoom range and removes floating point drift. */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return ZOOM.default
  const clamped = Math.min(limits.max, Math.max(limits.min, zoom))
  // A wide range keeps four significant digits (0.0123 stays 0.0123); the standard one rounds to thousandths.
  if (limits !== DEFAULT_LIMITS) return Number(clamped.toPrecision(4))
  return Math.round(clamped * 1000) / 1000
}

/**
 * Zoom in (`steps` > 0) or out (`steps` < 0) by `steps × ZOOM.step`, clamped. With a wide range
 * (Simple Space) each step multiplies the zoom by 1.25 instead, so it reaches far with few steps.
 */
export function stepZoom(zoom: number, steps: number): number {
  if (limits !== DEFAULT_LIMITS) return clampZoom(zoom * Math.pow(1.25, steps))
  // Work in tenths to avoid accumulating 0.1 rounding errors.
  const tenths = Math.round(zoom / ZOOM.step) + steps
  return clampZoom(tenths * ZOOM.step)
}

/** A grid size preference: a whole number of diagram units in [GRID.min, GRID.max], else the default. */
export function sanitizeGridSize(size: unknown): number {
  if (typeof size !== 'number' || !Number.isFinite(size)) return GRID.size
  const n = Math.round(size)
  return n >= GRID.min && n <= GRID.max ? n : GRID.size
}

/**
 * Distance between drawn grid lines for `gridSize`: every `GRID.lineEvery` grid steps, doubled
 * until it is at least `GRID.minLineSpacing` so a fine grid does not fill the canvas with lines.
 */
export function gridLineSpacing(gridSize: number): number {
  let step = sanitizeGridSize(gridSize) * GRID.lineEvery
  while (step < GRID.minLineSpacing) step *= 2
  return step
}

/**
 * Export bounds: the union of all view boxes (including sub-views such as edge labels),
 * expanded by `margin` (default 10) on every side. `null` for an empty diagram.
 */
export function exportBounds(boxes: readonly Rect[], margin: number = EXPORT.margin): Rect | null {
  const u = unionRects(boxes)
  return u ? inflateRect(u, margin) : null
}

/** Padding kept around the content when deciding whether it fits the viewport. */
export const CANVAS_FIT_PADDING = 10
/** Extra scroll room beyond the content once it does not fit the viewport. */
const CANVAS_SCROLL_MARGIN = 400

/**
 * Canvas extent (diagram units) along one axis for content ending at `contentEnd`: exactly the
 * viewport when the content fits it at `zoom` (so no scrollbar appears, e.g. after "Fit to
 * window"), else the content plus a scroll margin to work beyond its edge.
 */
export function canvasExtent(contentEnd: number, viewportPx: number, zoom: number): number {
  const visible = viewportPx / zoom
  if (viewportPx > 0 && contentEnd + CANVAS_FIT_PADDING <= visible) return visible
  return Math.max(contentEnd + CANVAS_SCROLL_MARGIN, visible)
}

/** Room a long canvas always keeps below the content, in screen pixels (any zoom). */
const LONG_CANVAS_ROOM = 600
/** Screens of height a long canvas has at least. */
const LONG_CANVAS_SCREENS = 3

/**
 * Height (diagram units) of the canvas of a process that grows downward (RAD): at least three
 * screens, and always 600 screen pixels of room below the content, whatever the zoom.
 */
export function longCanvasExtent(contentEnd: number, viewportPx: number, zoom: number): number {
  return Math.max(canvasExtent(contentEnd, viewportPx, zoom), contentEnd + LONG_CANVAS_ROOM / zoom, (LONG_CANVAS_SCREENS * viewportPx) / zoom)
}

/**
 * The zoom at which content ending at `contentEnd` fills the viewport width: at most 100%, and
 * never below `minZoom` (content wider than that opens at `minZoom` and scrolls sideways).
 */
export function fitWidthZoom(contentEnd: number, viewportPx: number, minZoom = 0): number {
  return Math.max(minZoom, Math.min(1, (viewportPx - 20) / (contentEnd + CANVAS_FIT_PADDING)))
}

/**
 * Lowest zoom a long canvas (RAD) opens at: below it the 10-11 unit labels of the diagram styles
 * stop being comfortable to read.
 */
export const LONG_CANVAS_MIN_OPEN_ZOOM = 0.8

/**
 * Snapping step of an infinite canvas: a power of two that is about `base` pixels on screen at
 * `zoom` (so 8 at 100%, 16 at 50%, 4 at 200%), never below 2 units.
 */
export function scaledGrid(base: number, zoom: number): number {
  if (!(zoom > 0)) return base
  return Math.max(2, 2 ** Math.round(Math.log2(base / zoom)))
}

/** Distance between grid lines of an infinite canvas: 1, 2 or 5 times a power of ten, at least ~32 screen pixels. */
export function infiniteLineSpacing(zoom: number): number {
  const raw = 32 / Math.max(zoom, 1e-9)
  const pow = 10 ** Math.floor(Math.log10(raw))
  const m = raw / pow
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * pow
}
