/**
 * Interactive diagram editor (spec 02 §7): renders the active diagram as SVG and handles
 * selection, rubber band, move (with snap and re-containment), resize handles, node and edge
 * creation with the current tool, edge bend/segment editing and reconnection, edge label drags,
 * inline (quick) editing, keyboard delete/nudge/tab, pan and zoom.
 *
 * It reads the model from the project store and changes it only through `commands/` operations.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type React from 'react'
import { addAttribute, addEnumerationLiteral, addExtensionPoint, addOperation } from '../../commands'
import { isKindOf, type Diagram, type Elem, type Point, type View } from '../../model'
import { projectStore, useProjectStore } from '../../store'
import { preparePicture, PICTURE_MAX_BYTES } from '../picture/prepare'
import {
  GRID,
  CANVAS_FIT_PADDING,
  boundsOfPoints,
  canvasExtent,
  canvasPalette,
  clampZoom,
  setZoomLimits,
  fitWidthZoom,
  longCanvasExtent,
  LONG_CANVAS_MIN_OPEN_ZOOM,
  edgeAnchor,
  edgeHitCursor,
  gridLineSpacing,
  infiniteLineSpacing,
  scaledGrid,
  handleCursor,
  isRectilinearStyle,
  rectFromPoints,
  resizeByHandle,
  rubberBandModeFor,
  sanitizeGridSize,
  snap,
  snapWithDeadZone,
  stepZoom,
  EdgePosition,
  type CanvasMode,
  type HandlePosition,
  type Rect,
  type RubberBandMode,
  type SegmentOrientation
} from '../core'
import { nameEditText } from '../layout/helpers'
import { computeDiagramLayout } from '../layout/layoutDiagram'
import { getTextMeasurer } from '../layout/measurer'
import type { DiagramLayout, EditRegion, EditTarget, NodeDivider } from '../layout/types'
import { CanvasContext } from '../render/canvasContext'
import { DiagramContent } from '../render/DiagramContent'
import { nodeNotationFor } from '../render/registry'
import { markEnterGesture } from './enterGesture'
import { copySelection, pasteClipboard } from '../commands'
import {
  createEdgeBetween,
  createEndpointMessage,
  createNodeAt,
  setCreationScale,
  createTextAt,
  deleteViews,
  findDropContainer,
  hooksFor,
  isContainmentChange,
  isNodeKind,
  moveAxisOf,
  moveEdgeLabel,
  moveSelection,
  previewLayout,
  reconnectEnd,
  refusedDropHost,
  resizeNode,
  resizeSubView,
  setEdgeVertices,
  toolName,
  type DiagramEnv,
  type SegmentDrag,
  type ToolSpec
} from './actions'
import { connectionRefusal, dropRefusal, refusalReason, withArticle, readableName } from './feedback'
import { releaseActiveEditor, setActiveEditor, setContextEdgeEnd, takeReveal, type EditorHandle } from './activeEditor'
import { edgeEditAt, edgeSlotAt, endElementAt } from './edgeEnds'
import { bandSelection, hitTestDiagram, type DiagramHit } from './hitTest'
import { DragOverlay, SelectionOverlay, type DragPreview } from './Overlays'
import { junctionOn } from '../simplespace/connections'
import { HighlightOverlay } from './HighlightOverlay'
import { applyQuickEdit } from './quickEditApply'
import { drawnRowsOf, offsetAtPoint } from './inPlaceCaret'
import { endLiveText, freezeTextSize, setLiveText } from './liveText'
import { DEFAULT_FONT } from '../core'
import { QuickEditor, type QuickEditAction, type QuickEditState } from './QuickEditor'

/** The active toolbox tool: a key of `NODE_KINDS` / `EDGE_KINDS` (plus message presets), or null for Select. */
export type ToolSelection = ToolSpec | null

export interface DiagramEditorProps {
  readonly diagramId: string
  readonly tool: ToolSelection
  /** Called after the tool created something (the UI decides whether to revert to Select). */
  readonly onToolUsed: () => void
  /** Called when a click on an existing block leaves a node tool (it selects the block instead). */
  readonly onToolExit?: () => void
  /** 0.1..3.0 */
  readonly zoom: number
  readonly onZoomChange: (zoom: number) => void
  readonly showGrid: boolean
  readonly snapToGrid: boolean
  /** Grid step in diagram units (drawing, snapping, Shift+arrow nudge); default `GRID.size`. */
  readonly gridSize?: number
  /** Font size given to new views that would take the default font (13); default 13. */
  readonly defaultFontSize?: number
  /** The canvas to draw on (default light); never changes the model. */
  readonly canvas?: CanvasMode
  /** No zoom was chosen for this diagram yet: a long canvas (RAD) fits its width on opening. */
  readonly fitOnOpen?: boolean
  /** Reader view: nothing can be changed; a click on a view that opens something (a Simple Space block) opens it. */
  readonly readOnly?: boolean
  /**
   * Whether a double-click on a block opens the diagram inside it. A Simple Space editor edits the text on a double-click
   * (Ctrl/Cmd+click or "Open inside" enter); the reader and other notations open on a double-click. Default: true.
   */
  readonly doubleClickEnters?: boolean
  /**
   * Shows a brief, non-blocking message to the user: why a gesture was refused (a connection the
   * rules do not allow, an element that cannot be placed there). Called at most once per gesture.
   */
  readonly onNotify?: (message: string) => void
}

type Gesture =
  | { type: 'click'; start: Point }
  | {
      type: 'move'
      start: Point
      ids: string[]
      nodes: View[]
      boxes: Rect[]
      primary: Rect
      moved: boolean
      clickedId: string
      reselect: boolean
      dx: number
      dy: number
      container: View | null
      recontain: boolean
      axis: 'horz' | 'vert' | null
      /** Option/Alt held: move the selection without the views grouped with it (`moveGroup`). */
      alone: boolean
      /** The grabbed node snaps by its center (`NodeLayout.snapCenter`). */
      snapCenter: boolean
    }
  | { type: 'divider'; start: Point; viewId: string; divider: NodeDivider; y: number; moved: boolean }
  | { type: 'edge-shift'; start: Point; edgeId: string; points: Point[]; dy: number; moved: boolean }
  | { type: 'resize'; start: Point; id: string; handle: HandlePosition; box: Rect; minWidth: number; minHeight: number; keepRatio: boolean; rect: Rect }
  | { type: 'band'; start: Point; additive: boolean; rect: Rect | null; mode: RubberBandMode }
  | { type: 'create-node'; start: Point; kind: string; rect: Rect }
  /** `handle`: started with the Select tool on a node's edge handle (`DiagramHooks.dragHandle`); a click there is a click on the node. */
  | { type: 'create-edge'; start: Point; tool: ToolSpec; tailId: string; from: Point; path: Point[]; handle?: boolean }
  | { type: 'vertex'; start: Point; edgeId: string; index: number; points: Point[]; end: 'tail' | 'head' | null; moved: boolean }
  | { type: 'segment'; start: Point; edgeId: string; index: number; orientation: SegmentOrientation; base: Point[]; points: Point[]; moved: boolean }
  | { type: 'run'; start: Point; edgeId: string; drag: SegmentDrag; value: number; moved: boolean }
  | { type: 'label'; start: Point; edgeId: string; labelViewId: string | null; box: Rect; current: Rect; moved: boolean }
  | { type: 'pan'; startClient: Point; scroll: Point }

const DRAG_THRESHOLD = 3
/** Margin kept around the content when an infinite canvas opens on it or fits it, in screen pixels. */
const FIT_MARGIN = 40

/** Duration of the zoom transition (none when the system asks for reduced motion). */
const ZOOM_ANIMATION_MS = 160

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  } catch {
    return false
  }
}

/**
 * The edit a drag gesture commits on release, for the live preview while dragging (null when the
 * gesture has nothing to show yet or is previewed with an overlay only: creation, reconnection).
 */
function gestureChange(g: Gesture, env: DiagramEnv, layout: DiagramLayout): (() => void) | null {
  switch (g.type) {
    case 'move':
      return g.moved ? () => moveSelection(env, g.ids, g.dx, g.dy, g.recontain ? { container: g.container } : undefined, layout, { alone: g.alone }) : null
    case 'resize':
      // The original box is passed too, so the hooks (text scaling) run in the live preview as well.
      return g.rect !== g.box ? () => resizeNode(env, g.id, g.rect, g.box) : null
    case 'divider':
      return g.moved ? () => resizeSubView(env, g.divider.viewId, g.y - g.divider.top) : null
    case 'edge-shift':
      return g.moved && g.dy !== 0 ? () => moveSelection(env, [g.edgeId], 0, g.dy, undefined, layout) : null
    case 'vertex': {
      if (!g.moved) return null
      if (!g.end) return () => setEdgeVertices(env, g.edgeId, g.points)
      // Ends of edges whose diagram previews reconnection: the edge is shown reattached where it would drop.
      const end = g.end
      const at = g.points[g.index]
      if (!hooksFor(env.diagram)?.liveReconnect || !at) return null
      const targetId = reconnectTarget(env, layout, at, 1)
      return targetId
        ? () => {
            if (!reconnectEnd(env, g.edgeId, end, targetId, at)) throw new Error('not reconnected')
          }
        : null
    }
    case 'run':
      return g.moved && g.value !== g.drag.value ? () => g.drag.commit(g.value) : null
    case 'segment':
      return g.moved ? () => setEdgeVertices(env, g.edgeId, g.points) : null
    case 'label': {
      const labelViewId = g.labelViewId
      return g.moved && labelViewId ? () => moveEdgeLabel(env, layout, g.edgeId, labelViewId, g.current) : null
    }
    case 'create-node':
      // No live layout while drawing: the outline follows the pointer, and the element is placed on release.
      // A dry run per frame re-laid-out and re-rendered the whole diagram, which made the drag jump.
      return null
    default:
      return null
  }
}

/** The view a dragged edge end lands on at `p` (the diagram's hook, else the node under `p`). */
function reconnectTarget(env: DiagramEnv, layout: DiagramLayout, p: Point, zoom: number): string | null {
  const hook = hooksFor(env.diagram)?.pickReconnect
  if (hook) return hook(layout, p)
  return hitTestDiagram(layout, p, { selected: new Set(), zoom, nodesOnly: true })?.viewId ?? null
}

function isTextInput(el: EventTarget | null): boolean {
  const e = el as HTMLElement | null
  return !!e && (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.isContentEditable)
}

function edgeMidBox(points: readonly Point[]): Rect {
  const a = points.length > 0 ? edgeAnchor(points, EdgePosition.Middle).anchor : { x: 0, y: 0 }
  return { left: a.x - 60, top: a.y - 10, width: 120, height: 20 }
}

const NUDGE_CODES: Record<string, [number, number]> = { KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, -1], KeyS: [0, 1] }

export function DiagramEditor(props: DiagramEditorProps): React.JSX.Element {
  const { diagramId, tool, onToolUsed, onToolExit, zoom: targetZoom, onZoomChange, showGrid, snapToGrid, onNotify, defaultFontSize } = props
  const baseGrid = sanitizeGridSize(props.gridSize ?? GRID.size)
  /** The zoom drawn: follows `targetZoom` with a short transition (see the zoom effect below). */
  const [zoom, setShownZoom] = useState(targetZoom)
  const engine = useProjectStore((s) => s.engine)
  const repository = useProjectStore((s) => s.repository)
  const version = useProjectStore((s) => s.version)
  /** Lays the diagram out again without a model change (the letter size frozen while an edit was open is released). */
  const refreshLayout = (): void => projectStore.setState((s) => ({ version: s.version + 1 }))
  const selectedViewIds = useProjectStore((s) => s.selectedViewIds)
  const select = useProjectStore((s) => s.select)
  const openDiagram = useProjectStore((s) => s.openDiagram)
  /** The diagram inside a block that opens (its own inner space), or null. */
  const innerDiagramOf = (viewId: string): Diagram | null => {
    const view = repository.get(viewId) as View | undefined
    const target = view ? nodeNotationFor(view).openTarget?.(view) : null
    return target && isKindOf(target, 'Diagram') ? target : null
  }
  const measurer = getTextMeasurer()
  const gridId = useId().replace(/:/g, '')

  const diagramEl = repository.get(diagramId)
  const diagram = isKindOf(diagramEl, 'Diagram') ? (diagramEl as Diagram) : null

  // ---- Layout (recomputed on every model change; unchanged views keep their layout object).
  const previousLayout = useRef<DiagramLayout | null>(null)
  const layout = useMemo(() => {
    if (!diagram) return null
    const next = computeDiagramLayout(diagram, repository, measurer, { previous: previousLayout.current })
    previousLayout.current = next
    return next
    // `version` changes whenever the mutable model changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagram, repository, measurer, version])

  // Selection restricted to this diagram's laid-out views.
  const selected = useMemo(
    () => (layout ? selectedViewIds.filter((id) => layout.nodes.has(id) || layout.edges.has(id)) : []),
    [layout, selectedViewIds]
  )
  const selectedSet = useMemo(() => new Set(selected), [selected])

  const env = useMemo<DiagramEnv | null>(
    () => (diagram ? { engine, diagram, measurer, ...(defaultFontSize !== undefined ? { defaultFontSize } : {}) } : null),
    [engine, diagram, measurer, defaultFontSize]
  )

  // An infinite canvas (Simple Space) has no scrollbars: the view is panned freely, in any direction, and
  // the snapping step follows the zoom so a block snaps by about the same amount on screen at any zoom.
  const infinite = env ? hooksFor(env.diagram)?.infinite === true : false
  const grid = infinite ? scaledGrid(baseGrid, targetZoom) : baseGrid
  const [pan, setPan] = useState<Point>({ x: -40, y: -40 })
  const panRef = useRef<Point>({ x: -40, y: -40 })

  // ---- Refs for event handlers (always current values).
  const scrollRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const spaceDown = useRef(false)
  const readOnly = props.readOnly === true
  const doubleClickEnters = props.doubleClickEnters !== false
  const live = useRef({ zoom, targetZoom, layout, selected, selectedSet, env, tool, snapToGrid, grid, onNotify, infinite, readOnly, doubleClickEnters })
  live.current = { zoom, targetZoom, layout, selected, selectedSet, env, tool, snapToGrid, grid, onNotify, infinite, readOnly, doubleClickEnters }
  /** The view's offset in screen pixels: the scroll position, or the free pan of an infinite canvas. */
  const getScroll = useCallback((): Point => {
    if (live.current.infinite) return panRef.current
    const el = scrollRef.current
    return el ? { x: el.scrollLeft, y: el.scrollTop } : { x: 0, y: 0 }
  }, [])
  const setScroll = useCallback((x: number, y: number): void => {
    if (live.current.infinite) {
      panRef.current = { x, y }
      setPan({ x, y })
      return
    }
    const el = scrollRef.current
    if (!el) return
    el.scrollLeft = Math.max(0, x)
    el.scrollTop = Math.max(0, y)
  }, [])
  /** Reports why a gesture was refused (see `onNotify`). */
  const notify = useCallback((reason: string): void => live.current.onNotify?.(reason), [])

  const [preview, setPreview] = useState<DragPreview | null>(null)
  /** While dragging: the diagram as it will be when the gesture is released (see `scheduleLive`). */
  const [liveLayout, setLiveLayout] = useState<DiagramLayout | null>(null)
  /** The layout of the text being typed (the view grows with it), for the commit. */
  const typedLayout = useRef<DiagramLayout | null>(null)
  const liveFrame = useRef<number | null>(null)
  const liveFallback = useRef<DragPreview | null>(null)
  const [cursor, setCursor] = useState<string>('default')
  /** Last pointer position over the canvas (diagram units), to refresh the cursor without a move. */
  const lastPointer = useRef<Point | null>(null)
  const [editing, setEditing] = useState<QuickEditState | null>(null)
  const [viewport, setViewport] = useState({ width: 800, height: 600 })
  const pendingEdit = useRef<{ viewId: string; elementId?: string } | null>(null)
  // Bumped to run the pending-edit effect even when the layout did not change.
  const [editTick, setEditTick] = useState(0)
  const requestEdit = useCallback((viewId: string, elementId?: string) => {
    pendingEdit.current = elementId ? { viewId, elementId } : { viewId }
    setEditTick((n) => n + 1)
  }, [])
  const pendingScroll = useRef<{ anchor: Point; screen: Point } | null>(null)

  // ---- Viewport size.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = (): void => setViewport({ width: el.clientWidth, height: el.clientHeight })
    update()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [])

  /** What is drawn: the live drag result while dragging, else the model's layout. */
  const shown = liveLayout ?? layout
  const bounds = shown?.bounds
  const canvasWidth = canvasExtent(bounds ? bounds.left + bounds.width : 0, viewport.width, zoom)
  const longCanvas = env ? hooksFor(env.diagram)?.longCanvas === true : false
  const canvasHeight = (longCanvas ? longCanvasExtent : canvasExtent)(bounds ? bounds.top + bounds.height : 0, viewport.height, zoom)

  // What is created on an infinite canvas looks the same size on screen at any zoom.
  useEffect(() => {
    setCreationScale(infinite ? Number((1 / targetZoom).toPrecision(3)) : 1)
    return () => setCreationScale(1)
  }, [infinite, targetZoom])

  // The zoom range of the diagram type (Simple Space zooms far in and out) holds while it is on screen.
  const limitsOf = env ? hooksFor(env.diagram)?.zoomLimits : undefined
  useLayoutEffect(() => {
    setZoomLimits(limitsOf)
    return () => setZoomLimits(undefined)
  }, [limitsOf])

  // An infinite canvas opens on its content (once per diagram).
  const panned = useRef<string | null>(null)
  useEffect(() => {
    if (!infinite || panned.current === diagramId || !layout) return
    panned.current = diagramId
    const b = layout.bounds
    if (b) setScroll(b.left * live.current.zoom - FIT_MARGIN, b.top * live.current.zoom - FIT_MARGIN)
    else setScroll(-FIT_MARGIN, -FIT_MARGIN)
  }, [infinite, diagramId, layout, setScroll])

  // A long canvas (RAD) opened without a zoom of its own fits the width of its roles, once.
  const fitted = useRef(false)
  useEffect(() => {
    if (fitted.current || !props.fitOnOpen || !longCanvas || viewport.width <= 0) return
    const b = layout?.bounds
    if (!b) return
    fitted.current = true
    // Never below a readable zoom: wider processes open at it on their first role (top left).
    const z = clampZoom(fitWidthZoom(b.left + b.width, viewport.width, LONG_CANVAS_MIN_OPEN_ZOOM))
    if (z !== targetZoom) onZoomChange(z)
    const scroller = scrollRef.current
    if (scroller) scroller.scrollTo({ left: 0, top: 0 })
  }, [props.fitOnOpen, longCanvas, viewport.width, layout, targetZoom, onZoomChange])

  // ---- Coordinates.
  const toDiagram = useCallback((clientX: number, clientY: number): Point => {
    const svg = svgRef.current
    const r = svg?.getBoundingClientRect()
    const z = live.current.zoom
    const pan0 = live.current.infinite ? panRef.current : { x: 0, y: 0 }
    return r ? { x: (clientX - r.left + pan0.x) / z, y: (clientY - r.top + pan0.y) / z } : { x: 0, y: 0 }
  }, [])

  const snapValue = useCallback((v: number): number => (live.current.snapToGrid ? snap(v, live.current.grid) : Math.round(v)), [])

  // ---- Zoom keeping a screen point fixed.
  /** Set when the next zoom change must apply at once (continuous trackpad pinch). */
  const zoomImmediately = useRef(false)
  const zoomAround = useCallback(
    (next: number, screen: Point, animate = true) => {
      const el = scrollRef.current
      // The anchor is taken at the zoom drawn now (possibly mid-transition).
      const z = live.current.zoom
      const target = clampZoom(next)
      if (!el || target === live.current.targetZoom) return
      const at = getScroll()
      pendingScroll.current = { anchor: { x: (at.x + screen.x) / z, y: (at.y + screen.y) / z }, screen }
      zoomImmediately.current = !animate
      onZoomChange(target)
    },
    [onZoomChange, getScroll]
  )

  // Zoom transition: the drawn zoom eases toward the target; a new target restarts from where it is.
  useEffect(() => {
    const from = live.current.zoom
    const immediate = zoomImmediately.current
    zoomImmediately.current = false
    if (from === targetZoom) return
    if (immediate || prefersReducedMotion()) {
      setShownZoom(targetZoom)
      return
    }
    const start = performance.now()
    let frame = requestAnimationFrame(function step(now: number): void {
      const t = Math.min(1, Math.max(0, (now - start) / ZOOM_ANIMATION_MS))
      const eased = 1 - (1 - t) ** 3
      setShownZoom(t === 1 ? targetZoom : from + (targetZoom - from) * eased)
      if (t < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [targetZoom])

  // Keeps the anchored point under the same screen point on every frame of the transition.
  useLayoutEffect(() => {
    const p = pendingScroll.current
    if (!p) return
    if (zoom === live.current.targetZoom) pendingScroll.current = null
    setScroll(p.anchor.x * zoom - p.screen.x, p.anchor.y * zoom - p.screen.y)
  }, [zoom, setScroll])

  // Scrolls a view revealed from elsewhere (Model Explorer, Select in Diagram) into view.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || !layout) return
    const id = takeReveal((viewId) => layout.nodes.has(viewId) || layout.edges.has(viewId))
    if (!id) return
    const node = layout.nodes.get(id)
    const points = node ? null : (layout.edges.get(id)?.points ?? [])
    const box = node ? node.box : boundsOfPoints(points ?? [])
    if (!box) return
    const z = zoom
    const left = box.left * z
    const top = box.top * z
    const right = (box.left + box.width) * z
    const bottom = (box.top + box.height) * z
    const at = getScroll()
    const visible = left >= at.x && top >= at.y && right <= at.x + el.clientWidth && bottom <= at.y + el.clientHeight
    if (visible) return
    setScroll((left + right) / 2 - el.clientWidth / 2, (top + bottom) / 2 - el.clientHeight / 2)
  }, [layout, selectedViewIds, zoom, getScroll, setScroll])

  // Ctrl/Cmd + wheel zoom around the cursor (non-passive listener so the page does not zoom/scroll).
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) {
        // An infinite canvas has no scrollbars: the wheel and the trackpad pan it.
        if (live.current.infinite) {
          e.preventDefault()
          const at = getScroll()
          setScroll(at.x + e.deltaX, at.y + e.deltaY)
        }
        return
      }
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      // From the target, so quick wheel steps accumulate while the transition runs.
      const z = live.current.targetZoom
      // Mouse wheel notches step (animated); trackpad pinches arrive as many small deltas and follow the fingers.
      const notch = Math.abs(e.deltaY) >= 40
      const next = notch ? stepZoom(z, e.deltaY < 0 ? 1 : -1) : z * Math.exp(-e.deltaY * 0.01)
      zoomAround(next, { x: e.clientX - rect.left, y: e.clientY - rect.top }, notch)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAround, getScroll, setScroll])

  // ---- Quick edit.
  /** The field a text target edits (a title is the name), or null for other targets. */
  const textFieldOf = (t: EditTarget): string | null => (t.kind === 'field' ? t.field : t.kind === 'custom' ? 'name' : null)
  /** Whether typing this target makes its node grow (a Simple Space block, see `growsWithText`). */
  const growsWhileTyped = (target: EditTarget): boolean => {
    const en = live.current.env
    return en !== null && hooksFor(en.diagram)?.growsWithText === true && textFieldOf(target) !== null
  }
  const openRegion = useCallback((viewId: string, region: EditRegion, caret?: number) => {
    // A text typed now keeps the letter size it has now (it grows the block instead of changing size).
    // The letter the typing keeps is the view's own size (the region's font may already be fitted to the block).
    const en = live.current.env
    const field = textFieldOf(region.target)
    if (en && field !== null && hooksFor(en.diagram)?.growsWithText === true) {
      const own = (repository.get(viewId) as unknown as { font?: { size?: number } } | undefined)?.font?.size
      freezeTextSize(viewId, typeof own === 'number' ? own : DEFAULT_FONT.size)
      // The block is laid out at once as it is typed (the frozen size, the open field): the hint of an empty text, the
      // caret and the first letter all have the size, place and line height the typing keeps (nothing jumps at the first key).
      setLiveText(viewId, field, region.text)
      const next = previewLayout(en, () => undefined, previousLayout.current)
      const key = JSON.stringify(region.target)
      const typed = next?.nodes.get(viewId)?.regions.find((r) => JSON.stringify(r.target) === key)
      if (next && typed) {
        setLiveLayout(next)
        region = { ...region, box: typed.box, font: typed.font, ...(typed.lineHeight ? { lineHeight: typed.lineHeight } : {}) }
      }
    }
    setEditing({ viewId, target: region.target, box: region.box, text: region.text, font: region.font, multiline: region.multiline === true, ...(region.inPlace ? { inPlace: region.inPlace } : {}), ...(region.enterNext ? { enterNext: true } : {}), ...(region.lineHeight ? { lineHeight: region.lineHeight } : {}), ...(caret !== undefined ? { caret } : {}) })
  }, [])

  const openQuickEdit = useCallback(
    (viewId: string, elementId?: string): boolean => {
      const l = live.current.layout
      if (!l) return false
      const node = l.nodes.get(viewId)
      if (node) {
        const region = elementId
          ? node.regions.find((r) => 'elementId' in r.target && r.target.elementId === elementId)
          : node.regions[0]
        if (region) openRegion(viewId, region)
        return region !== undefined
      }
      const edge = l.edges.get(viewId)
      const view = repository.get(viewId) as View | undefined
      if (!edge || !view) return false
      const label = edge.labels.find((lb) => lb.edit && (!elementId || ('elementId' in lb.edit && lb.edit.elementId === elementId)))
      if (label?.edit) {
        openRegion(viewId, { box: label.box, target: label.edit, text: label.editText ?? label.text, font: label.font })
        return true
      }
      if (edge.fallbackEdit) {
        openRegion(viewId, { box: edgeMidBox(edge.points), target: edge.fallbackEdit.target, text: edge.fallbackEdit.text, font: edge.style.font })
        return true
      }
      if (view.model && !edge.nameless && edge.points.length > 0) {
        openRegion(viewId, { box: edgeMidBox(edge.points), target: { kind: 'name', elementId: view.model._id }, text: nameEditText(view.model), font: edge.style.font })
        return true
      }
      return false
    },
    [openRegion, repository]
  )

  // Open a quick edit requested before the layout contained its target.
  useEffect(() => {
    const p = pendingEdit.current
    if (!p || !layout) return
    pendingEdit.current = null
    openQuickEdit(p.viewId, p.elementId)
  }, [layout, openQuickEdit, editTick])

  const regionsInOrder = useCallback((viewId: string): EditRegion[] => live.current.layout?.nodes.get(viewId)?.regions.slice() ?? [], [])

  /** Each key typed in place: the view grows to hold the text (the layout reads the typed text, at the frozen size). */
  const onTextChange = useCallback(
    (text: string): void => {
      const cur = editing
      const en = live.current.env
      if (!cur || !en || !growsWhileTyped(cur.target)) return
      setLiveText(cur.viewId, textFieldOf(cur.target) ?? 'name', text)
      const next = previewLayout(en, () => undefined, previousLayout.current)
      if (!next) return
      typedLayout.current = next
      setLiveLayout(next)
      // The edit box follows the view (the text is centered in it).
      const key = JSON.stringify(cur.target)
      const region = next.nodes.get(cur.viewId)?.regions.find((r) => JSON.stringify(r.target) === key)
      if (region) setEditing((prev) => (prev && prev.viewId === cur.viewId && JSON.stringify(prev.target) === key ? { ...prev, box: region.box } : prev))
    },
    [editing]
  )

  const commitEdit = useCallback(
    (text: string, action: QuickEditAction): boolean => {
      const current = editing
      if (!current) return true
      const unchanged = text === current.text
      // The height the typed text needed (the view keeps it: it does not shrink back on the commit).
      const typed = growsWhileTyped(current.target) ? typedLayout.current?.nodes.get(current.viewId)?.box : undefined
      const typedNodeRegions = typedLayout.current?.nodes.get(current.viewId)?.regions
      stopLive()
      typedLayout.current = null
      endLiveText(current.viewId)
      if (unchanged && !typed) refreshLayout()
      if (!unchanged || typed) {
        // The text and the height are one operation: one undo.
        let applied = true
        engine.transact(unchanged ? 'Resize' : 'Edit Text', () => {
          if (!unchanged && !applyQuickEdit(engine, current.target, text)) {
            applied = false
            return
          }
          if (!unchanged && live.current.env) hooksFor(live.current.env.diagram)?.quickEditApplied?.(live.current.env, current.viewId, current.target, current.text, text)
          const grown = repository.get(current.viewId) as (View & { left: number; top: number; width: number; height: number }) | undefined
          if (typed && live.current.env && grown && (typed.height > grown.height || typed.width > grown.width)) resizeNode(live.current.env, grown._id, { left: grown.left, top: grown.top, width: Math.max(grown.width, typed.width), height: Math.max(grown.height, typed.height) })
        })
        if (!applied) return false
      }
      setEditing(null)
      const target = current.target
      // The regions of the text as it was typed (the committed layout does not have it yet).
      const typedRegions = typed === undefined ? undefined : typedNodeRegions
      const view = repository.get(current.viewId) as View | undefined
      const classifierId = 'classifierId' in target ? target.classifierId : target.kind === 'name' && isKindOf(view?.model, 'UMLClassifier') ? view?.model?._id : undefined
      const classifier = classifierId ? repository.get(classifierId) : undefined
      if ((action === 'add-item' || action === 'add-operation') && classifier && view) {
        const added: { el: Elem | null } = { el: null }
        engine.transact(action === 'add-operation' ? 'Add Operation' : 'Add Attribute', (b) => {
          if (action === 'add-operation') {
            added.el = addOperation(engine, classifier)
            if (view['suppressOperations'] === true) b.set(view, 'suppressOperations', false)
          } else if (target.kind === 'literal' || (isKindOf(classifier, 'UMLEnumeration') && target.kind === 'name')) {
            added.el = addEnumerationLiteral(engine, classifier)
            if (view['suppressLiterals'] === true) b.set(view, 'suppressLiterals', false)
          } else if (isKindOf(classifier, 'UMLUseCase') && target.kind === 'name') {
            // Use case name or extension point row: add an extension point.
            added.el = addExtensionPoint(engine, classifier)
          } else {
            added.el = addAttribute(engine, classifier)
            if (view['suppressAttributes'] === true) b.set(view, 'suppressAttributes', false)
          }
        })
        if (added.el) requestEdit(current.viewId, added.el._id)
      } else if (action === 'previous' || action === 'next') {
        const regions = typedRegions ?? regionsInOrder(current.viewId)
        const key = (t: EditTarget): string => ('elementId' in t ? t.elementId : t.viewId)
        const i = regions.findIndex((r) => key(r.target) === key(target))
        const next = regions[i + (action === 'next' ? 1 : -1)]
        // Regions of one element (a Simple Space title and its paragraph) are opened by region, not by element.
        const sameElement = next !== undefined && 'elementId' in next.target && 'elementId' in target && next.target.elementId === target.elementId
        if (next && 'elementId' in next.target && !sameElement) requestEdit(current.viewId, next.target.elementId)
        else if (next) openRegion(current.viewId, next)
      }
      scrollRef.current?.focus({ preventScroll: true })
      return true
    },
    [editing, engine, repository, regionsInOrder, openRegion, requestEdit]
  )

  const cancelEdit = useCallback(() => {
    stopLive()
    typedLayout.current = null
    if (editing) endLiveText(editing.viewId)
    refreshLayout()
    setEditing(null)
    scrollRef.current?.focus({ preventScroll: true })
  }, [editing])

  // ---- Active editor handle (commands: fit, paste position, quick edit, zoom).
  /** The picture placer of the last render (the handle is made before it, once). */
  const pictureRef = useRef<((file: Blob, at: Point | null, intoSelected?: boolean) => Promise<void>) | null>(null)
  const handle = useMemo<EditorHandle>(
    () => ({
      diagramId,
      viewportCenter() {
        const el = scrollRef.current
        const z = live.current.zoom
        const at = getScroll()
        return el ? { x: (at.x + el.clientWidth / 2) / z, y: (at.y + el.clientHeight / 2) / z } : { x: 200, y: 200 }
      },
      viewport() {
        const el = scrollRef.current
        const z = live.current.zoom
        const at = getScroll()
        const rect = el ? { left: at.x / z, top: at.y / z, width: el.clientWidth / z, height: el.clientHeight / z } : { left: 0, top: 0, width: 400, height: 400 }
        return { rect, zoom: z }
      },
      zoomToView(viewId: string) {
        const el = scrollRef.current
        const node = live.current.layout?.nodes.get(viewId)
        if (!el || !node) return
        const made = (repository.get(viewId) as { scale?: unknown } | undefined)?.scale
        const target = clampZoom(typeof made === 'number' && made > 0 ? 1 / made : 1)
        const box = node.box
        const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
        const screen = { x: el.clientWidth / 2, y: el.clientHeight / 2 }
        if (target === live.current.targetZoom) {
          pendingScroll.current = null
          setScroll(center.x * target - screen.x, center.y * target - screen.y)
          return
        }
        pendingScroll.current = { anchor: center, screen }
        onZoomChange(target)
      },
      zoomKeepingCenter(next: number) {
        const el = scrollRef.current
        zoomAround(next, el ? { x: el.clientWidth / 2, y: el.clientHeight / 2 } : { x: 0, y: 0 })
      },
      fitToWindow() {
        const el = scrollRef.current
        const b = live.current.layout?.bounds
        if (!el || !b) return
        if (live.current.infinite) {
          // Fit the content, wherever it is, with a margin around it.
          const z = clampZoom(Math.min(1, (el.clientWidth - 2 * FIT_MARGIN) / Math.max(1, b.width), (el.clientHeight - 2 * FIT_MARGIN) / Math.max(1, b.height)))
          pendingScroll.current = { anchor: { x: b.left - FIT_MARGIN / z, y: b.top - FIT_MARGIN / z }, screen: { x: 0, y: 0 } }
          if (z === live.current.targetZoom) setScroll(b.left * z - FIT_MARGIN, b.top * z - FIT_MARGIN)
          else onZoomChange(z)
          return
        }
        const z = clampZoom(Math.min(1, (el.clientWidth - 20) / (b.left + b.width + CANVAS_FIT_PADDING), (el.clientHeight - 20) / (b.top + b.height + CANVAS_FIT_PADDING)))
        pendingScroll.current = { anchor: { x: 0, y: 0 }, screen: { x: 0, y: 0 } }
        if (z === live.current.targetZoom) {
          el.scrollLeft = 0
          el.scrollTop = 0
        } else onZoomChange(z)
      },
      openQuickEdit(viewId: string) {
        openQuickEdit(viewId)
      },
      focus() {
        scrollRef.current?.focus({ preventScroll: true })
      },
      acceptsPictures() {
        const en = live.current.env
        return en !== null && hooksFor(en.diagram)?.addPicture !== undefined
      },
      pasteImage(file: Blob, intoSelected?: boolean) {
        void pictureRef.current?.(file, null, intoSelected)
      }
    }),
    [diagramId, zoomAround, onZoomChange, openQuickEdit, getScroll, setScroll, repository]
  )

  useEffect(() => {
    setActiveEditor(handle)
    return () => releaseActiveEditor(handle)
  }, [handle])

  // ---- Live drag preview: once per frame, the gesture's edit runs as a dry run and its layout is
  // drawn, so views, attached edges and growing containers follow the pointer. `fallback` is the
  // outline overlay shown when the gesture has no live preview (or the dry run fails).
  const scheduleLive = (fallback: DragPreview | null): void => {
    liveFallback.current = fallback
    if (liveFrame.current !== null) return
    liveFrame.current = requestAnimationFrame(() => {
      liveFrame.current = null
      const g = gesture.current
      const { layout: l, env: en } = live.current
      if (!g || !l || !en) return
      const change = gestureChange(g, en, l)
      const next = change ? previewLayout(en, change, previousLayout.current) : null
      const fb = liveFallback.current
      setLiveLayout(next)
      // With a live layout only the drop-target highlight (or the snapped end of a reconnected edge) remains as an overlay.
      const snapped = next && g.type === 'vertex' && g.end ? next.edges.get(g.edgeId)?.points : undefined
      const snapPoint = snapped ? (g.type === 'vertex' && g.end === 'tail' ? snapped[0] : snapped[snapped.length - 1]) : undefined
      setPreview(
        snapPoint
          ? { kind: 'snap', point: snapPoint }
          : next
            ? fb?.kind === 'boxes' && fb.container
              ? { kind: 'boxes', rects: [], container: fb.container }
              : null
            : fb
      )
    })
  }

  const stopLive = (): void => {
    if (liveFrame.current !== null) cancelAnimationFrame(liveFrame.current)
    liveFrame.current = null
    liveFallback.current = null
    setLiveLayout(null)
  }

  useEffect(
    () => () => {
      if (liveFrame.current !== null) cancelAnimationFrame(liveFrame.current)
    },
    []
  )

  // Back to Select (Esc / A / the toolbox) drops a half-drawn node or edge of the previous tool,
  // and the cursor at once becomes what the Select tool shows there (not only after a move).
  useEffect(() => {
    if (tool === null) {
      if (lastPointer.current) updateHoverCursor(lastPointer.current)
      else setCursor('default')
    }
    const g = gesture.current
    if (tool !== null || !g || (g.type !== 'create-node' && g.type !== 'create-edge')) return
    gesture.current = null
    setPreview(null)
    stopLive()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a tool change cancels
  }, [tool])

  // ---- Selection helpers.
  const setSelection = useCallback((ids: readonly string[]) => select({ views: ids }), [select])

  // ---- Pointer handling.
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>): void => {
    const { env: en, selectedSet: sel, selected: selIds, tool: t, zoom: z } = live.current
    // While a text is typed, what is drawn is the typed layout (a block grown by the typing): the press is
    // read against it, so the handles of the grown block are where they are seen. (The focus taken below
    // closes the edit, which keeps the grown size.)
    const l = typedLayout.current ?? live.current.layout
    if (!l || !en) return
    scrollRef.current?.focus({ preventScroll: true })
    setActiveEditor(handle)
    const p = toDiagram(e.clientX, e.clientY)
    const mod = e.metaKey || e.ctrlKey
    const el = scrollRef.current

    // Pan: middle button, Space+drag, or Mod+drag on empty canvas.
    const hit = hitTestDiagram(l, p, { selected: sel, zoom: z })
    if (e.button === 1 || (e.button === 0 && (spaceDown.current || (mod && !hit && !t)))) {
      if (el) gesture.current = { type: 'pan', startClient: { x: e.clientX, y: e.clientY }, scroll: getScroll() }
      e.currentTarget.setPointerCapture(e.pointerId)
      e.preventDefault()
      return
    }
    if (e.button === 2) {
      // Right-click selects the view under the pointer (if not selected) for the context menu.
      const id = hit ? (hit.kind !== 'handle' ? hit.viewId : null) : (edgeSlotAt(l, p)?.viewId ?? null)
      const edge = id ? l.edges.get(id) : undefined
      const endId = edge ? endElementAt(edge, p) : null
      setContextEdgeEnd(id && endId ? { viewId: id, endId } : null)
      if (!id) setSelection([])
      else if (!sel.has(id)) setSelection([id])
      return
    }
    if (e.button !== 0) return
    if (live.current.readOnly) {
      // Reader view: a click selects; a double-click opens a block (see onDoubleClick). Nothing is dragged or created.
      setSelection(hit?.kind === 'node' ? [hit.viewId] : [])
      return
    }
    if (mod && !t && !live.current.doubleClickEnters && hit?.kind === 'node') {
      // Simple Space editor: Ctrl/Cmd+click enters a block (a double-click edits its text instead).
      const inner = innerDiagramOf(hit.viewId)
      if (inner) {
        markEnterGesture()
        openDiagram(inner._id)
        return
      }
    }
    e.currentTarget.setPointerCapture(e.pointerId)

    if (t) {
      if (isNodeKind(t.kind)) {
        // A click on an existing block selects it and leaves a node tool (even a locked one): new blocks go on empty canvas only.
        if (hit?.kind === 'node') {
          onToolExit?.()
          setSelection([hit.viewId])
          return
        }
        const start = { x: snapValue(p.x), y: snapValue(p.y) }
        gesture.current = { type: 'create-node', start, kind: t.kind, rect: { left: start.x, top: start.y, width: 0, height: 0 } }
      } else if (t.freeEnd === 'tail') {
        // Found message: starts on empty canvas, ends on a lifeline.
        gesture.current = { type: 'create-edge', start: p, tool: t, tailId: '', from: p, path: [p] }
        setPreview({ kind: 'line', from: p, to: p })
      } else {
        const hooks = hooksFor(en.diagram)
        const pickedId = hooks?.pickEnd ? hooks.pickEnd(l, p, t) : null
        const target = hooks?.pickEnd ? (pickedId ? { viewId: pickedId } : null) : hitTestDiagram(l, p, { selected: new Set(), zoom: z, nodesOnly: true })
        // A line tool pressed on a line starts a branch from it (the line is not selected or moved).
        const lineId = !target && hooks?.pickReconnect ? hooks.pickReconnect(l, p) : null
        const line = lineId ? l.edges.get(lineId) : undefined
        const joinAt = line ? junctionOn(line.points, p) : null
        if (lineId && joinAt) {
          gesture.current = { type: 'create-edge', start: p, tool: t, tailId: lineId, from: joinAt, path: [p] }
          setPreview({ kind: 'line', from: joinAt, to: p })
          return
        }
        if (!target && hooks?.freeEnds?.(t)) {
          // Line tools that may start on empty canvas (IDEF0 boundary arrows).
          gesture.current = { type: 'create-edge', start: p, tool: t, tailId: '', from: p, path: [p] }
          setPreview({ kind: 'line', from: p, to: p })
        }
        if (target) {
          const box = l.nodes.get(target.viewId)?.box
          const from = box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : p
          if (t.selfConnection) {
            const id = createEdgeBetween(en, l, t, target.viewId, target.viewId, p, notify)
            if (id) {
              setSelection([id])
              onToolUsed()
              if ((repository.get(id) as View | undefined)?.model) requestEdit(id)
            }
            return
          }
          gesture.current = { type: 'create-edge', start: p, tool: t, tailId: target.viewId, from, path: [p] }
          setPreview({ kind: 'line', from, to: p })
        }
      }
      return
    }

    if (!hit) {
      gesture.current = { type: 'band', start: p, additive: e.shiftKey || mod, rect: null, mode: 'contain' }
      return
    }
    // Edges that move along one axis (sequence messages): dragging shifts the whole edge.
    const shiftEdge = hit.kind === 'edge' || hit.kind === 'edge-segment' || (hit.kind === 'edge-vertex' && !hit.isEnd) ? l.edges.get(hit.viewId) : undefined
    if (shiftEdge?.dragAxis === 'vert' && !e.shiftKey && !mod) {
      if (!sel.has(hit.viewId)) setSelection([hit.viewId])
      gesture.current = { type: 'edge-shift', start: p, edgeId: hit.viewId, points: shiftEdge.points.map((q) => ({ ...q })), dy: 0, moved: false }
      return
    }
    switch (hit.kind) {
      case 'divider': {
        const divider = l.nodes.get(hit.viewId)?.dividers?.[hit.index]
        if (divider) gesture.current = { type: 'divider', start: p, viewId: hit.viewId, divider, y: divider.y, moved: false }
        return
      }
      case 'handle': {
        const node = l.nodes.get(hit.viewId)
        if (!node) return
        gesture.current = {
          type: 'resize',
          start: p,
          id: hit.viewId,
          handle: hit.handle,
          box: node.box,
          minWidth: node.minWidth,
          minHeight: node.minHeight,
          keepRatio: node.sizable === 'ratio',
          rect: node.box
        }
        return
      }
      case 'edge-vertex': {
        const edge = l.edges.get(hit.viewId)
        if (!edge) return
        const n = edge.points.length
        gesture.current = {
          type: 'vertex',
          start: p,
          edgeId: hit.viewId,
          index: hit.index,
          points: edge.points.map((q) => ({ ...q })),
          end: hit.isEnd ? (hit.index === 0 ? 'tail' : hit.index === n - 1 ? 'head' : null) : null,
          moved: false
        }
        return
      }
      case 'edge-segment': {
        const edge = l.edges.get(hit.viewId)
        if (!edge) return
        const segmentDrag = hooksFor(en.diagram)?.segmentDrag?.(en, l, hit.viewId, hit.index)
        if (segmentDrag !== undefined) {
          gesture.current = segmentDrag ? { type: 'run', start: p, edgeId: hit.viewId, drag: segmentDrag, value: segmentDrag.value, moved: false } : { type: 'click', start: p }
        } else if (isRectilinearStyle(edge.lineStyle)) {
          gesture.current = { type: 'segment', start: p, edgeId: hit.viewId, index: hit.index, orientation: hit.orientation, base: edge.points.map((q) => ({ ...q })), points: [...edge.points], moved: false }
        } else {
          // Dragging the middle of a segment inserts a bend point there.
          const points = edge.points.map((q) => ({ ...q }))
          points.splice(hit.index + 1, 0, { x: Math.round(p.x), y: Math.round(p.y) })
          gesture.current = { type: 'vertex', start: p, edgeId: hit.viewId, index: hit.index + 1, points, end: null, moved: false }
        }
        return
      }
      case 'edge-label': {
        if (!sel.has(hit.viewId)) setSelection([hit.viewId])
        gesture.current = { type: 'label', start: p, edgeId: hit.viewId, labelViewId: hit.label.viewId, box: hit.label.box, current: hit.label.box, moved: false }
        return
      }
      case 'edge': {
        if (e.shiftKey || mod) setSelection(sel.has(hit.viewId) ? selIds.filter((id) => id !== hit.viewId) : [...selIds, hit.viewId])
        else if (!sel.has(hit.viewId)) setSelection([hit.viewId])
        gesture.current = { type: 'click', start: p }
        return
      }
      case 'node': {
        const handleTool = !e.shiftKey && !mod ? hooksFor(en.diagram)?.dragHandle?.(l, hit.viewId, p) : null
        if (handleTool) {
          // A node's edge handle (an IDEF0 pending arrow): dragging draws an edge from it.
          setSelection([hit.viewId])
          gesture.current = { type: 'create-edge', start: p, tool: handleTool, tailId: hit.viewId, from: p, path: [p], handle: true }
          return
        }
        let ids: string[]
        let reselect = false
        if (e.shiftKey || mod) {
          ids = sel.has(hit.viewId) ? selIds.filter((id) => id !== hit.viewId) : [...selIds, hit.viewId]
          setSelection(ids)
          if (sel.has(hit.viewId)) {
            gesture.current = { type: 'click', start: p }
            return
          }
        } else if (!sel.has(hit.viewId)) {
          ids = [hit.viewId]
          setSelection(ids)
        } else {
          ids = selIds
          reselect = selIds.length > 1
        }
        const nodes = ids.map((id) => repository.get(id)).filter((v): v is View => isKindOf(v, 'NodeView'))
        const movable = nodes.filter((v) => l.nodes.get(v._id)?.movable !== false)
        const boxes = movable.map((v) => l.nodes.get(v._id)?.box).filter((b): b is Rect => b !== undefined)
        const primary = l.nodes.get(hit.viewId)?.box ?? boxes[0]
        if (!primary || movable.length === 0) {
          gesture.current = { type: 'click', start: p }
          return
        }
        gesture.current = {
          type: 'move',
          start: p,
          ids: ids.filter((id) => movable.some((v) => v._id === id) || l.edges.has(id)),
          nodes: movable,
          boxes,
          primary,
          moved: false,
          clickedId: hit.viewId,
          reselect,
          dx: 0,
          dy: 0,
          container: null,
          recontain: false,
          axis: moveAxisOf(l, movable.map((v) => v._id)),
          alone: e.altKey,
          snapCenter: l.nodes.get(hit.viewId)?.snapCenter === true
        }
        return
      }
    }
  }

  /** Where a branch would join the line under `p`, while a Line or Arrow tool is active (null on blocks and empty canvas). */
  const joinPointAt = (l: DiagramLayout, p: Point, t: ToolSpec): Point | null => {
    if (isNodeKind(t.kind)) return null
    const hooks = live.current.env ? hooksFor(live.current.env.diagram) : undefined
    if (!hooks?.pickReconnect) return null
    if (hitTestDiagram(l, p, { selected: new Set(), zoom: live.current.zoom, nodesOnly: true })) return null
    const id = hooks.pickReconnect(l, p)
    const line = id ? l.edges.get(id) : undefined
    return line ? junctionOn(line.points, p) : null
  }

  const updateHoverCursor = (p: Point): void => {
    const { layout: l, selectedSet: sel, zoom: z, tool: t } = live.current
    if (!l) return
    if (t) {
      setCursor('crosshair')
      const join = joinPointAt(l, p, t)
      setPreview((prev) => (join ? { kind: 'snap', point: join } : prev?.kind === 'snap' ? null : prev))
      return
    }
    if (spaceDown.current) return setCursor('grab')
    const hit = hitTestDiagram(l, p, { selected: sel, zoom: z })
    let c = 'default'
    if (hit?.kind === 'handle') c = handleCursor(hit.handle)
    else if (hit?.kind === 'divider' || ((hit?.kind === 'edge' || hit?.kind === 'edge-segment') && sel.has(hit.viewId) && l.edges.get(hit.viewId)?.dragAxis === 'vert')) c = 'ns-resize'
    else if (hit?.kind === 'edge-vertex') c = edgeHitCursor({ kind: 'vertex', index: hit.index, isEnd: hit.isEnd })
    else if (hit?.kind === 'edge-segment') {
      const edge = l.edges.get(hit.viewId)
      const en = live.current.env
      const drag = en ? hooksFor(en.diagram)?.segmentDrag?.(en, l, hit.viewId, hit.index) : undefined
      if (drag !== undefined) c = drag ? (drag.axis === 'y' ? 'ns-resize' : 'ew-resize') : 'default'
      else c = edge && !isRectilinearStyle(edge.lineStyle) ? 'crosshair' : edgeHitCursor({ kind: 'segment', index: hit.index, orientation: hit.orientation })
    } else if (hit?.kind === 'node' && sel.has(hit.viewId)) c = 'move'
    else if (hit?.kind === 'edge-label') c = 'move'
    if (c !== cursor) setCursor(c)
  }

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>): void => {
    const g = gesture.current
    const p = toDiagram(e.clientX, e.clientY)
    lastPointer.current = p
    if (!g) {
      updateHoverCursor(p)
      return
    }
    const { layout: l, env: en, snapToGrid: snapOn, grid: gs } = live.current
    if (!l || !en) return
    switch (g.type) {
      case 'pan': {
        setScroll(g.scroll.x - (e.clientX - g.startClient.x), g.scroll.y - (e.clientY - g.startClient.y))
        return
      }
      case 'click':
        return
      case 'move': {
        const rawDx = p.x - g.start.x
        const rawDy = p.y - g.start.y
        if (!g.moved && Math.hypot(rawDx, rawDy) * live.current.zoom < DRAG_THRESHOLD) return
        g.moved = true
        const step = snapOn ? gs : 1
        // Thread symbols snap by their center, so symbols of different widths stay on one axis.
        const anchor = g.snapCenter ? g.primary.left + g.primary.width / 2 : g.primary.left
        g.dx = g.axis === 'vert' ? 0 : snapWithDeadZone(anchor, anchor + rawDx, step) - anchor
        g.dy = g.axis === 'horz' ? 0 : snapWithDeadZone(g.primary.top, g.primary.top + rawDy, step) - g.primary.top
        const container = findDropContainer(en, l, p, g.nodes)
        g.container = container
        g.recontain = isContainmentChange(g.nodes, container)
        scheduleLive({
          kind: 'boxes',
          rects: g.boxes.map((b) => ({ ...b, left: b.left + g.dx, top: b.top + g.dy })),
          container: g.recontain && container ? (l.nodes.get(container._id)?.box ?? null) : null
        })
        return
      }
      case 'divider': {
        if (!g.moved && Math.abs(p.y - g.start.y) * live.current.zoom < DRAG_THRESHOLD) return
        g.moved = true
        const raw = g.divider.y + p.y - g.start.y
        g.y = Math.min(g.divider.maxY, Math.max(g.divider.minY, snapOn ? snap(raw, gs) : Math.round(raw)))
        scheduleLive({ kind: 'polyline', points: [{ x: g.divider.left, y: g.y }, { x: g.divider.left + g.divider.width, y: g.y }] })
        return
      }
      case 'edge-shift': {
        if (!g.moved && Math.abs(p.y - g.start.y) * live.current.zoom < DRAG_THRESHOLD) return
        g.moved = true
        const y0 = g.points[0]?.y ?? 0
        g.dy = (snapOn ? snap(y0 + p.y - g.start.y, gs) : Math.round(y0 + p.y - g.start.y)) - y0
        scheduleLive({ kind: 'polyline', points: g.points.map((q) => ({ x: q.x, y: q.y + g.dy })) })
        return
      }
      case 'resize': {
        const dx = p.x - g.start.x
        const dy = p.y - g.start.y
        let r = resizeByHandle(g.box, g.handle, dx, dy, { minWidth: g.minWidth, minHeight: g.minHeight, keepRatio: g.keepRatio })
        if (snapOn && !g.keepRatio) r = snapResized(r, g.box, g.handle, g.minWidth, g.minHeight, gs)
        g.rect = r
        scheduleLive({ kind: 'boxes', rects: [r] })
        return
      }
      case 'band': {
        if (Math.hypot(p.x - g.start.x, p.y - g.start.y) * live.current.zoom < DRAG_THRESHOLD && !g.rect) return
        g.rect = rectFromPoints(g.start, p)
        // Left to right encloses (window), right to left crosses (AutoCAD style).
        g.mode = rubberBandModeFor(g.start, p)
        setPreview({ kind: 'band', rect: g.rect, mode: g.mode })
        return
      }
      case 'create-node': {
        const end = { x: snapValue(p.x), y: snapValue(p.y) }
        g.rect = rectFromPoints(g.start, end)
        if (g.rect.width > 0 || g.rect.height > 0) scheduleLive({ kind: 'boxes', rects: [g.rect] })
        return
      }
      case 'create-edge': {
        g.path.push(p)
        const line = g.tailId ? l.edges.get(g.tailId) : undefined
        if (line) {
          // A branch: its start stays on the line; over a block it goes straight to that block.
          const block = hitTestDiagram(l, p, { selected: new Set(), zoom: live.current.zoom, nodesOnly: true })
          const box = block ? l.nodes.get(block.viewId)?.box : undefined
          if (box) {
            const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
            const from = junctionOn(line.points, center) ?? g.from
            const to = { x: from.x, y: from.y < box.top ? box.top : box.top + box.height }
            setPreview({ kind: 'branch', from, to, target: box })
            return
          }
          const from = junctionOn(line.points, p) ?? g.from
          setPreview({ kind: 'line', from, to: p })
          return
        }
        setPreview({ kind: 'line', from: g.from, to: p })
        return
      }
      case 'vertex': {
        if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) * live.current.zoom < DRAG_THRESHOLD) return
        g.moved = true
        const q = g.end ? p : { x: snapOn ? snap(p.x, gs) : Math.round(p.x), y: snapOn ? snap(p.y, gs) : Math.round(p.y) }
        g.points[g.index] = q
        scheduleLive({ kind: 'polyline', points: [...g.points] })
        return
      }
      case 'segment': {
        if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) * live.current.zoom < DRAG_THRESHOLD) return
        g.moved = true
        const pts = g.base.map((q) => ({ ...q }))
        const a = pts[g.index] as Point
        const b = pts[g.index + 1] as Point
        if (g.orientation === 'horizontal') {
          const y = snapOn ? snap(a.y + (p.y - g.start.y), gs) : Math.round(a.y + (p.y - g.start.y))
          pts[g.index] = { x: a.x, y }
          pts[g.index + 1] = { x: b.x, y }
        } else {
          const x = snapOn ? snap(a.x + (p.x - g.start.x), gs) : Math.round(a.x + (p.x - g.start.x))
          pts[g.index] = { x, y: a.y }
          pts[g.index + 1] = { x, y: b.y }
        }
        // Keep the ends attached: an end segment that moved gets a connecting vertex.
        if (g.index === 0) pts.splice(1, 0, { ...(g.base[0] as Point), ...(g.orientation === 'horizontal' ? { y: (pts[0] as Point).y } : { x: (pts[0] as Point).x }) })
        if (g.index + 1 === g.base.length - 1) pts.push({ ...(g.base[g.base.length - 1] as Point) })
        g.points = pts
        scheduleLive({ kind: 'polyline', points: pts })
        return
      }
      case 'run': {
        const delta = g.drag.axis === 'y' ? p.y - g.start.y : p.x - g.start.x
        if (!g.moved && Math.abs(delta) * live.current.zoom < DRAG_THRESHOLD) return
        g.moved = true
        const raw = g.drag.value + delta
        g.value = snapOn ? snap(raw, gs) : Math.round(raw)
        scheduleLive(null)
        return
      }
      case 'label': {
        g.moved = true
        g.current = { ...g.box, left: Math.round(g.box.left + p.x - g.start.x), top: Math.round(g.box.top + p.y - g.start.y) }
        scheduleLive({ kind: 'boxes', rects: [g.current] })
        return
      }
    }
  }

  const finishGesture = (e: React.PointerEvent<SVGSVGElement>, cancelled: boolean): void => {
    const g = gesture.current
    gesture.current = null
    setPreview(null)
    // The committed layout replaces the live one in the same render: no jump on release.
    stopLive()
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    const { layout: l, env: en, selected: selIds } = live.current
    if (!g || !l || !en || cancelled) return
    const p = toDiagram(e.clientX, e.clientY)
    switch (g.type) {
      case 'move': {
        if (!g.moved) {
          if (g.reselect) setSelection([g.clickedId])
          // A Shift or Cmd/Ctrl click only changes the selection.
          if (!e.shiftKey && !e.metaKey && !e.ctrlKey) hooksFor(en.diagram)?.clickView?.(en, l, g.clickedId, p)
          return
        }
        // Dropped inside a container that does not take these views: they stay where they belong.
        const refused = refusedDropHost(en, l, p, g.nodes, g.boxes.map((b) => ({ ...b, left: b.left + g.dx, top: b.top + g.dy })))
        moveSelection(en, g.ids, g.dx, g.dy, g.recontain ? { container: g.container } : undefined, l, { alone: g.alone })
        if (refused) notify(dropRefusal(g.nodes, refused))
        return
      }
      case 'resize':
        if (g.rect !== g.box) resizeNode(en, g.id, g.rect, g.box)
        return
      case 'divider':
        if (g.moved) resizeSubView(en, g.divider.viewId, g.y - g.divider.top)
        return
      case 'edge-shift':
        if (g.moved && g.dy !== 0) moveSelection(en, [g.edgeId], 0, g.dy, undefined, l)
        return
      case 'band': {
        if (!g.rect) {
          if (!g.additive) setSelection([])
          return
        }
        setSelection(bandSelection(l, g.rect, selIds, g.additive, g.mode))
        return
      }
      case 'create-node': {
        const id = createNodeAt(en, l, g.kind as never, g.rect, { onRefused: notify })
        if (id) {
          setSelection([id])
          onToolUsed()
          requestEdit(id)
        }
        return
      }
      case 'create-edge': {
        const hooks = hooksFor(en.diagram)
        if (g.handle && Math.hypot(p.x - g.start.x, p.y - g.start.y) * live.current.zoom < DRAG_THRESHOLD) {
          hooks?.clickView?.(en, l, g.tailId, p)
          return
        }
        const pickedId = hooks?.pickEnd ? hooks.pickEnd(l, p, g.tool) : null
        const target = hooks?.pickEnd ? (pickedId ? { viewId: pickedId } : null) : hitTestDiagram(l, p, { selected: new Set(), zoom: live.current.zoom, nodesOnly: true })
        let hooked: string | null | undefined
        try {
          hooked = hooks?.createEdge?.(en, l, g.tool, g.tailId || null, target?.viewId ?? null, g.start, p, [...g.path, p])
        } catch (err) {
          notify(refusalReason(err, `Couldn't create ${withArticle(readableName(toolName(g.tool)))}`))
          return
        }
        if (hooked !== undefined) {
          if (hooked) {
            setSelection([hooked])
            onToolUsed()
            if (!g.handle) requestEdit(hooked)
          } else {
            const view = (id: string | undefined): View | null => (id ? ((repository.get(id) as View | undefined) ?? null) : null)
            notify(connectionRefusal(toolName(g.tool), view(g.tailId), view(target?.viewId)))
          }
          return
        }
        if (g.tool.freeEnd) {
          // Found message (free tail, lifeline at the release point) or lost message (free head).
          if (g.tool.freeEnd === 'head' && target) {
            notify('A lost message ends in empty space: release it away from other elements')
            return
          }
          const id =
            g.tool.freeEnd === 'tail'
              ? target
                ? createEndpointMessage(en, l, g.tool, target.viewId, g.start, g.start.y, notify)
                : null
              : createEndpointMessage(en, l, g.tool, g.tailId, p, g.start.y, notify)
          if (id) {
            setSelection([id])
            onToolUsed()
            requestEdit(id)
          }
          return
        }
        const id = target ? createEdgeBetween(en, l, g.tool, g.tailId, target.viewId, g.start, notify) : null
        if (id) {
          setSelection([id])
          onToolUsed()
          const view = repository.get(id) as View | undefined
          if (view?.model) requestEdit(id)
        }
        return
      }
      case 'vertex': {
        if (!g.moved) return
        if (g.end) {
          const targetId = reconnectTarget(en, l, p, live.current.zoom)
          if (targetId) reconnectEnd(en, g.edgeId, g.end, targetId, p, notify)
          else hooksFor(en.diagram)?.detachEnd?.(en, g.edgeId, g.end, p)
          return
        }
        setEdgeVertices(en, g.edgeId, g.points)
        return
      }
      case 'segment':
        if (g.moved) setEdgeVertices(en, g.edgeId, g.points)
        return
      case 'run':
        if (g.moved && g.value !== g.drag.value) g.drag.commit(g.value)
        return
      case 'label':
        if (g.moved && g.labelViewId) moveEdgeLabel(en, l, g.edgeId, g.labelViewId, g.current)
        return
      default:
        return
    }
  }

  /** A text edited in place opens with the caret on the character under the pointer (at its end when none is). */
  const caretUnder = (viewId: string, region: EditRegion, clientX: number, clientY: number): number | undefined => {
    if (!region.inPlace) return undefined
    const field = textFieldOf(region.target)
    if (field !== 'name' && field !== 'body') return undefined
    return offsetAtPoint(drawnRowsOf(viewId, field), clientX, clientY) ?? region.text.length
  }
  const onDoubleClick = (e: React.MouseEvent<SVGSVGElement>): void => {
    const { layout: l, env: en, selectedSet: sel, zoom: z, tool: t } = live.current
    if (!l || !en || t) return
    const p = toDiagram(e.clientX, e.clientY)
    const hit: DiagramHit | null = hitTestDiagram(l, p, { selected: sel, zoom: z })
    if (live.current.readOnly) {
      // Reader view: a double-click enters a block; nothing else can change.
      if (hit?.kind === 'node') {
        const inner = innerDiagramOf(hit.viewId)
        if (inner) openDiagram(inner._id)
      }
      return
    }
    if (!hit) {
      // The empty role name / multiplicity slot of an (unselected) association end.
      const slot = edgeSlotAt(l, p)
      if (slot) {
        setSelection([slot.viewId])
        openRegion(slot.viewId, slot.region)
        return
      }
      if (hooksFor(en.diagram)?.freeText === false) return
      const id = createTextAt(en, { x: snapValue(p.x), y: snapValue(p.y) })
      if (id) {
        setSelection([id])
        requestEdit(id)
      }
      return
    }
    if (hit.kind === 'node') {
      // Nodes that refer to something (interaction overview nodes) open their target instead.
      const nodeView = repository.get(hit.viewId) as View | undefined
      const target = nodeView ? nodeNotationFor(nodeView).openTarget?.(nodeView) : null
      if (target && !hit.region && live.current.doubleClickEnters) {
        if (isKindOf(target, 'Diagram')) openDiagram(target._id)
        else select({ elements: [target._id] })
        return
      }
      if (hit.region) openRegion(hit.viewId, hit.region, caretUnder(hit.viewId, hit.region, e.clientX, e.clientY))
      else openQuickEdit(hit.viewId)
    } else if (hit.kind === 'edge-label') {
      const label = hit.label
      if (label.edit) openRegion(hit.viewId, { box: label.box, target: label.edit, text: label.editText ?? label.text, font: label.font })
    } else if (hit.kind === 'edge' || hit.kind === 'edge-segment' || hit.kind === 'edge-vertex') {
      // Near an end of an association-style edge: that end (its multiplicity); else the name.
      const edge = l.edges.get(hit.viewId)
      const region = edge ? edgeEditAt(edge, p) : null
      if (region) openRegion(hit.viewId, region)
      else if (edge?.endEdits) openQuickEdit(hit.viewId, (repository.get(hit.viewId) as View | undefined)?.model?._id)
      else openQuickEdit(hit.viewId)
    }
  }

  // ---- Keyboard (canvas focused).
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.defaultPrevented || isTextInput(e.target)) return
    const { env: en, selected: selIds, layout: l } = live.current
    if (!en || !l) return
    const mod = e.metaKey || e.ctrlKey
    if (e.key === ' ') {
      spaceDown.current = true
      setCursor('grab')
      e.preventDefault()
      return
    }
    if (live.current.readOnly) return
    if (e.key === 'Escape') {
      if (gesture.current) {
        gesture.current = null
        setPreview(null)
        stopLive()
        e.preventDefault()
      }
      return
    }
    if (mod) {
      const key = e.key.toLowerCase()
      if (key === 'a') {
        setSelection(l.order.filter((id) => l.nodes.has(id) || l.edges.has(id)))
      } else if (key === 'c') {
        copySelection()
      } else if (key === 'x') {
        if (copySelection()) deleteViews(en, selIds)
      } else if (key === 'v') {
        void pasteClipboard()
      } else return
      e.preventDefault()
      return
    }
    // Simple Space: Alt+W/A/S/D nudge too, so the whole keyboard stays under the left hand.
    const wasd = e.altKey && !e.ctrlKey && !e.metaKey && hooksFor(en.diagram)?.arrowsNavigate ? NUDGE_CODES[e.code] : undefined
    if (wasd && selIds.length > 0) {
      const step = e.shiftKey ? live.current.grid : 1
      moveSelection(en, selIds, wasd[0] * step, wasd[1] * step, undefined, l)
      e.preventDefault()
      return
    }
    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        if (selIds.length > 0) deleteViews(en, selIds)
        break
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (selIds.length === 0) return
        // Where the arrows are the diagram's own navigation (Simple Space), Alt+arrow nudges.
        if (hooksFor(en.diagram)?.arrowsNavigate && !e.altKey) return
        const step = e.shiftKey ? live.current.grid : 1
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        moveSelection(en, selIds, dx, dy, undefined, l)
        break
      }
      case 'Enter':
        if (selIds[0]) openQuickEdit(selIds[0])
        break
      case 'Tab': {
        const order = l.order
        if (order.length === 0) return
        const last = selIds[selIds.length - 1]
        const i = last ? order.indexOf(last) : -1
        const next = order[(i + (e.shiftKey ? -1 : 1) + order.length) % order.length]
        if (next) setSelection([next])
        break
      }
      default:
        return
    }
    e.preventDefault()
  }

  const releaseSpace = (): void => {
    if (!spaceDown.current) return
    spaceDown.current = false
    setCursor('default')
  }

  const onKeyUp = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === ' ') releaseSpace()
  }

  if (!diagram || !layout) {
    return <div className="ou-diagram-editor ou-diagram-editor--empty">Diagram not found.</div>
  }

  const width = canvasWidth * zoom
  const height = canvasHeight * zoom
  const { SvgOverlay, HtmlOverlay } = (env && hooksFor(env.diagram)) || {}
  const lineSpacing = infinite ? infiniteLineSpacing(zoom) : gridLineSpacing(grid)
  const effectiveCursor = gesture.current?.type === 'pan' ? 'grabbing' : tool ? 'crosshair' : cursor

  // ---- Pictures: pasted (Cmd/Ctrl+V) or dropped from another app, where the diagram type takes them.
  const takesPictures = (): boolean => {
    const en = live.current.env
    return en !== null && hooksFor(en.diagram)?.addPicture !== undefined
  }
  const placePicture = async (file: Blob, at: Point | null, intoSelected = false): Promise<void> => {
    const en = live.current.env
    const hooks = en ? hooksFor(en.diagram) : undefined
    if (!en || !hooks?.addPicture) return
    const picture = await preparePicture(file, PICTURE_MAX_BYTES)
    if (!picture) return notify('That is not a picture, or it is too large to keep in the file.')
    const el = scrollRef.current
    const z = live.current.zoom
    const at0 = getScroll()
    // Without a place (pasted), the picture goes to the middle of the visible area.
    const center = at ?? (el ? { x: (at0.x + el.clientWidth / 2) / z, y: (at0.y + el.clientHeight / 2) / z } : { x: 0, y: 0 })
    const current = live.current.layout
    if (!current) return
    // A picture dropped on a block (or added with a block selected) goes inside that block.
    const holder = at ? hitTestDiagram(current, at, { selected: new Set(), zoom: z, nodesOnly: true })?.viewId : intoSelected && selectedViewIds.length === 1 ? selectedViewIds[0] : undefined
    if (holder && hooks.setPicture?.(en, holder, picture.url)) return setSelection([holder])
    const id = hooks.addPicture(en, current, picture.url, center, picture)
    if (id) setSelection([id])
    else notify('A picture cannot go here.')
  }
  // Pasting is the Paste command's (it reads the clipboard): it calls `pasteImage` for a picture.
  pictureRef.current = placePicture
  const onDragOver = (e: React.DragEvent<HTMLDivElement>): void => {
    if (!takesPictures() || !Array.from(e.dataTransfer.types).includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }
  const onDrop = (e: React.DragEvent<HTMLDivElement>): void => {
    if (!takesPictures()) return
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'))
    if (!file) return
    e.preventDefault()
    void placePicture(file, toDiagram(e.clientX, e.clientY))
  }

  const palette = canvasPalette(props.canvas ?? 'light')

  return (
    <CanvasContext.Provider value={palette}>
      <div
        ref={scrollRef}
        className="ou-diagram-editor"
        data-canvas={palette.mode}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onFocus={() => setActiveEditor(handle)}
        // The Space key-up is lost when the focus leaves (another app, a panel): stop panning then.
        onBlur={releaseSpace}
        style={{ position: 'relative', overflow: infinite ? 'hidden' : 'auto', width: '100%', height: '100%', outline: 'none', background: palette.background }}
      >
        <div style={{ position: 'relative', width: infinite ? viewport.width : width, height: infinite ? viewport.height : height }}>
          <svg
            ref={svgRef}
            width={infinite ? viewport.width : width}
            height={infinite ? viewport.height : height}
            style={{ display: 'block', cursor: effectiveCursor, userSelect: 'none' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => finishGesture(e, false)}
            onPointerCancel={(e) => finishGesture(e, true)}
            onDoubleClick={onDoubleClick}
          >
            <g transform={infinite ? `scale(${zoom}) translate(${-pan.x / zoom} ${-pan.y / zoom})` : `scale(${zoom})`}>
              {showGrid && (
                <>
                  <defs>
                    <pattern id={gridId} width={lineSpacing} height={lineSpacing} patternUnits="userSpaceOnUse">
                      <path
                        d={`M${lineSpacing} 0 L0 0 L0 ${lineSpacing}`}
                        fill="none"
                        stroke={palette.grid}
                        strokeWidth={1 / zoom}
                      />
                    </pattern>
                  </defs>
                  <rect x={infinite ? pan.x / zoom : 0} y={infinite ? pan.y / zoom : 0} width={infinite ? viewport.width / zoom : canvasWidth} height={infinite ? viewport.height / zoom : canvasHeight} fill={`url(#${gridId})`} pointerEvents="none" />
                </>
              )}
              <DiagramContent layout={liveLayout ?? layout} />
              <SelectionOverlay layout={liveLayout ?? layout} selected={selected} zoom={zoom} />
              <HighlightOverlay layout={liveLayout ?? layout} zoom={zoom} />
              <DragOverlay preview={preview} zoom={zoom} />
              {SvgOverlay && env && <SvgOverlay env={env} layout={liveLayout ?? layout} zoom={zoom} notify={notify} />}
            </g>
          </svg>
          <div style={infinite ? { position: 'absolute', left: -pan.x, top: -pan.y } : undefined}>
            {editing && <QuickEditor key={`${editing.viewId}:${JSON.stringify(editing.target)}`} state={editing} zoom={zoom} onCommit={commitEdit} onCancel={cancelEdit} onTextChange={onTextChange} />}
            {HtmlOverlay && env && <HtmlOverlay env={env} layout={layout} zoom={zoom} notify={notify} />}
          </div>
        </div>
      </div>
    </CanvasContext.Provider>
  )
}

/** Snaps the moving sides of a resized box to the grid, keeping the minimum size. */
function snapResized(r: Rect, original: Rect, handle: HandlePosition, minW: number, minH: number, grid: number): Rect {
  let left = r.left
  let top = r.top
  let right = r.left + r.width
  let bottom = r.top + r.height
  const origRight = original.left + original.width
  const origBottom = original.top + original.height
  if (handle.includes('w')) left = Math.min(snap(left, grid), origRight - minW)
  if (handle.includes('e')) right = Math.max(snap(right, grid), original.left + minW)
  if (handle.includes('n')) top = Math.min(snap(top, grid), origBottom - minH)
  if (handle.includes('s')) bottom = Math.max(snap(bottom, grid), original.top + minH)
  return { left, top, width: right - left, height: bottom - top }
}

