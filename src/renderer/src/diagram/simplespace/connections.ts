/**
 * Where a Simple Space connection meets its blocks. By default an end is where the line toward the
 * other block crosses the border; dragging an end onto a block (the same one or another) pins it to
 * that point of the border. A pinned end is stored as a fraction of the block's box ("0.5,0"), so it
 * follows the block when it moves or is resized.
 */
import type { EdgeView, Point, View } from '../../model'
import { isKindOf } from '../../model'
import type { Rect } from '../core'
import { withGeometry, layoutOf, type DiagramEnv } from '../editor/actions'
import { routeEdgeView, type RoutedEdge } from '../layout/edges'
import type { LayoutContext } from '../layout/types'
import { createEdge } from '../../commands'

const FIELD = { tail: 'tailAnchor', head: 'headAnchor' } as const

/** A pinned end as fractions of the block's box, or null while the end is automatic. */
export function parseAnchor(value: unknown): Point | null {
  if (typeof value !== 'string') return null
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(value)
  if (!m) return null
  const x = Number(m[1])
  const y = Number(m[2])
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null
}

/** The point of the border of `box` closest to `p` (a point inside is pushed out to the nearest side), as fractions of the box. */
export function borderAnchor(box: Rect, p: Point): Point {
  const w = Math.max(1, box.width)
  const h = Math.max(1, box.height)
  let x = Math.min(1, Math.max(0, (p.x - box.left) / w))
  let y = Math.min(1, Math.max(0, (p.y - box.top) / h))
  const inside = p.x >= box.left && p.x <= box.left + box.width && p.y >= box.top && p.y <= box.top + box.height
  if (inside) {
    // Distances (in diagram units) to the four sides.
    const sides: Array<[number, () => void]> = [
      [x * w, () => (x = 0)],
      [(1 - x) * w, () => (x = 1)],
      [y * h, () => (y = 0)],
      [(1 - y) * h, () => (y = 1)]
    ]
    sides.sort((a, b) => a[0] - b[0])
    sides[0]?.[1]()
  }
  const round = (n: number): number => Math.round(n * 1000) / 1000
  return { x: round(x), y: round(y) }
}

/** The center of a block's box, or the origin when the block has no layout. */
function centerOf(block: View | null, ctx: LayoutContext): Point {
  const box = block ? ctx.nodeLayout(block._id)?.box : undefined
  return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: 0, y: 0 }
}

/** Whether a view is a Simple Space line. */
export function isLine(view: View): boolean {
  return isKindOf(view.model, 'SimpleSpaceConnection')
}

/**
 * Creates a branch: a line from `block` whose tail hangs on `line`. The saved tail block is the line's own
 * tail (what an older version reads); the head is `block`. One undo step.
 */
export function createBranch(env: DiagramEnv, line: EdgeView, block: View, kind: 'SimpleSpaceConnection' | 'SimpleSpaceArrow'): string | null {
  const fallback = line.tail as View | null
  if (!fallback || !env.engine.repository.get(line._id)) return null
  const plan = withGeometry(env, kind === 'SimpleSpaceArrow' ? 'Create Arrow' : 'Create Line', () => {
    const created = createEdge(env.engine, { kind, diagram: env.diagram, tail: fallback, head: block })
    if (created.view) env.engine.transact('Hang Branch', (b) => b.set(created.view as View, FIELD.tail, `on:${line._id}`))
    return created
  })
  return plan.view?._id ?? null
}

/** Distance from `p` to the segment a–b. */
function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** The Simple Space line under `p` (within a few units), or null: where a dropped line end hangs as a branch. */
export function lineUnder(layout: { readonly edges: ReadonlyMap<string, { readonly viewType: string; readonly points: readonly Point[] }> }, p: Point, tolerance = 8): string | null {
  for (const [id, edge] of layout.edges) {
    if (edge.viewType !== 'SimpleSpaceConnectionView') continue
    for (let i = 0; i + 1 < edge.points.length; i++) {
      const a = edge.points[i]
      const b = edge.points[i + 1]
      if (a && b && distanceToSegment(p, a, b) <= tolerance) return id
    }
  }
  return null
}

function format(a: Point): string {
  return `${a.x},${a.y}`
}

/**
 * Where the segment from `from` (outside `box`) toward `to` first meets the box's border, or null when it
 * does not. The routing stops ends a unit short of the border (its junction margin); a Simple Space line
 * must touch the border at any zoom, so its automatic ends are moved onto it here.
 */
export function borderPointToward(from: Point, to: Point, box: Rect): Point | null {
  const dx = to.x - from.x
  const dy = to.y - from.y
  let t0 = 0
  let t1 = 1
  const edges: ReadonlyArray<readonly [number, number]> = [
    [-dx, from.x - box.left],
    [dx, box.left + box.width - from.x],
    [-dy, from.y - box.top],
    [dy, box.top + box.height - from.y]
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const r = q / p
    if (p < 0) {
      if (r > t1) return null
      if (r > t0) t0 = r
    } else {
      if (r < t0) return null
      if (r < t1) t1 = r
    }
  }
  return t0 > 0 ? { x: from.x + dx * t0, y: from.y + dy * t0 } : null
}

/** Prefix of a tail anchor that hangs the line on another line (a branch of a T): `on:<connection id>`. */
const ON_LINE = 'on:'

/** The connection a branch hangs on, or null for a line that ends on blocks. */
export function hangsOn(edge: EdgeView): string | null {
  const v = edge[FIELD.tail]
  return typeof v === 'string' && v.startsWith(ON_LINE) ? v.slice(ON_LINE.length) : null
}

/** Whether `edge` depends on the connection `target` (directly or through other branches). Deep chains count as a cycle. */
export function dependsOn(edge: EdgeView, target: string, ctx: Pick<LayoutContext, 'repository'>, depth = 0): boolean {
  if (depth > MAX_DEPTH) return true
  const id = hangsOn(edge)
  if (id === null) return false
  if (id === target) return true
  const parent = ctx.repository.get(id) as EdgeView | undefined
  return parent ? dependsOn(parent, target, ctx, depth + 1) : false
}

const MAX_DEPTH = 16

/** Prefix of a tail anchor that frees a branch whose line was deleted: `at:x,y`, the point where it started. */
const FREE_AT = 'at:'

/** The point a freed branch starts at (diagram units), or null. */
function freeStartOf(edge: EdgeView): Point | null {
  const v = edge[FIELD.tail]
  if (typeof v !== 'string' || !v.startsWith(FREE_AT)) return null
  const m = /^at:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(v)
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null
}

/** The anchor a branch gets when its line is deleted: the point it started at, as a free start. */
export function freeAnchor(p: Point): string {
  return `${FREE_AT}${Math.round(p.x * 100) / 100},${Math.round(p.y * 100) / 100}`
}

/**
 * Whether the branch `edge` may hang on the line `parent`: not itself, and no cycle (`parent` must not
 * depend on `edge`).
 */
export function mayHangOn(edge: EdgeView, parent: EdgeView, ctx: Pick<LayoutContext, 'repository'>): boolean {
  return parent._id !== edge._id && !dependsOn(parent, edge._id, ctx)
}

/** Where a branch joins a line: the point of the line at the column (or row) of `at`, clamped to the line's extent. */
export function junctionOn(line: readonly Point[], at: Point): Point | null {
  return meetPoint(line, at)
}

/** The point of a line's route at the column (or row) of `x` (or `y`), clamped to the line's extent: where a branch meets it. */
function meetPoint(line: readonly Point[], at: Point): Point | null {
  const first = line[0]
  const last = line[line.length - 1]
  if (!first || !last || line.length < 2) return null
  if (Math.abs(last.x - first.x) >= Math.abs(last.y - first.y)) {
    const x = Math.min(Math.max(at.x, Math.min(first.x, last.x)), Math.max(first.x, last.x))
    const t = last.x === first.x ? 0 : (x - first.x) / (last.x - first.x)
    return { x, y: first.y + t * (last.y - first.y) }
  }
  const y = Math.min(Math.max(at.y, Math.min(first.y, last.y)), Math.max(first.y, last.y))
  const t = last.y === first.y ? 0 : (y - first.y) / (last.y - first.y)
  return { x: first.x + t * (last.x - first.x), y }
}

/** The route of a connection: the automatic one with its ends on the blocks' borders, or at their pinned anchors. */
/** Whether `at` lies within the extent of a line's route (its columns, or rows for a vertical line). */
function inSpan(line: readonly Point[], at: Point): boolean {
  const first = line[0]
  const last = line[line.length - 1]
  if (!first || !last || line.length < 2) return false
  const EPS_SPAN = 0.5
  if (Math.abs(last.x - first.x) >= Math.abs(last.y - first.y)) {
    return at.x >= Math.min(first.x, last.x) - EPS_SPAN && at.x <= Math.max(first.x, last.x) + EPS_SPAN
  }
  return at.y >= Math.min(first.y, last.y) - EPS_SPAN && at.y <= Math.max(first.y, last.y) + EPS_SPAN
}

/** The block at the end of a line that is nearest to `block` (the end a branch leaves from once it is off the line). */
function nearestEndOf(line: EdgeView, block: View, ctx: LayoutContext): View | null {
  const target = centerOf(block, ctx)
  const ends = [line.tail, line.head].filter((v): v is View => v !== null)
  let best: View | null = null
  let bestDistance = Infinity
  for (const end of ends) {
    const c = centerOf(end, ctx)
    const d = Math.hypot(c.x - target.x, c.y - target.y)
    if (d < bestDistance) {
      best = end
      bestDistance = d
    }
  }
  return best
}

/** The middle of the side of `box` that faces `toward`, as a saved anchor (fractions of the box). */
function sideFacing(box: Rect, toward: Point): string {
  const dx = toward.x - (box.left + box.width / 2)
  const dy = toward.y - (box.top + box.height / 2)
  if (Math.abs(dx) * box.height >= Math.abs(dy) * box.width) return dx >= 0 ? '1,0.5' : '0,0.5'
  return dy >= 0 ? '0.5,1' : '0.5,0'
}

/**
 * A branch off its line, routed as an ordinary connection from the line's end block to its own block. Both ends sit on
 * the middle of the side that faces the other block, so the connection never ends on a corner.
 */
function contourOf(edge: EdgeView, nearest: View, ctx: LayoutContext): EdgeView {
  const nearBox = ctx.nodeLayout(nearest._id)?.box
  const headBox = edge.head ? ctx.nodeLayout(edge.head._id)?.box : undefined
  if (!nearBox || !headBox || !edge.head) return { ...edge, tail: nearest }
  return {
    ...edge,
    tail: nearest,
    tailAnchor: sideFacing(nearBox, centerOf(edge.head, ctx)),
    headAnchor: sideFacing(headBox, centerOf(nearest, ctx))
  }
}

export function routeConnection(edge: EdgeView, ctx: LayoutContext, depth = 0): RoutedEdge {
  // A branch of a T: its start is where its block's column (or row) meets the line it hangs on, while that column
  // is within the line. Off the line, the branch is an ordinary connection from the line's end nearest its block.
  const parentId = hangsOn(edge)
  const parent = parentId !== null && depth < MAX_DEPTH ? (ctx.repository.get(parentId) as EdgeView | undefined) : undefined
  const parentLine = parent && mayHangOn(edge, parent, ctx) ? routeConnection(parent, ctx, depth + 1).points : null
  const column = centerOf(edge.head, ctx)
  const junction = parentLine && inSpan(parentLine, column) ? meetPoint(parentLine, column) : null
  const nearest = parent && parentLine && !junction ? nearestEndOf(parent, edge.head as View, ctx) : null
  const subject: EdgeView = nearest ? contourOf(edge, nearest, ctx) : edge
  const routed = routeEdgeView(subject, ctx)
  const points = [...routed.points]
  if (points.length < 2) return routed
  const free = freeStartOf(edge)
  for (const end of ['tail', 'head'] as const) {
    if (end === 'tail' && free) {
      points[0] = free
      continue
    }
    if (end === 'tail' && junction) {
      points[0] = junction
      continue
    }
    const anchor = parseAnchor(subject[FIELD[end]])
    const block = subject[end]
    const box = block ? ctx.nodeLayout(block._id)?.box : undefined
    if (!box) continue
    if (end === 'head' && junction) {
      // A branch stays vertical: from its start straight down (or up) to its block, even when the block is past the line's end.
      const straight = { x: junction.x, y: box.top + box.height / 2 }
      points[points.length - 1] = borderPointToward(junction, straight, box) ?? points[points.length - 1] ?? straight
      continue
    }
    const i = end === 'tail' ? 0 : points.length - 1
    if (anchor) {
      points[i] = { x: box.left + anchor.x * box.width, y: box.top + anchor.y * box.height }
      continue
    }
    // The line runs from the point beyond the end (the next one) through the end, into the block.
    const next = points[end === 'tail' ? 1 : points.length - 2]
    const current = points[i]
    if (!next || !current) continue
    const far = { x: next.x + (current.x - next.x) * 1000, y: next.y + (current.y - next.y) * 1000 }
    points[i] = borderPointToward(next, far, box) ?? current
  }
  return { ...routed, points }
}

/**
 * Reconnects one end of a connection to a block at `at` (the editor's reconnect hook): the end goes to
 * the nearest point of that block's border, on the same block or on another one at the same level.
 */
export function reconnectConnection(env: DiagramEnv, edge: EdgeView, end: 'tail' | 'head', view: View, at: Point | undefined): boolean | undefined {
  if (at && isKindOf(view.model, 'SimpleSpaceConnection')) {
    // A branch: only the tail end hangs on a line (the head goes to a block); a line may not hang on itself or on a dependent line.
    if (end !== 'tail' || !isKindOf(view, 'EdgeView') || !mayHangOn(edge, view as EdgeView, { repository: env.engine.repository })) return false
    const anchor = `on:${view._id}`
    if (edge[FIELD.tail] === anchor) return false
    withGeometry(env, 'Hang Branch', (b) => b.set(edge, FIELD.tail, anchor))
    return true
  }
  if (!at || !isKindOf(view.model, 'SimpleSpaceBlock')) return undefined
  const box = layoutOf(env).nodes.get(view._id)?.box
  if (!box) return false
  const anchor = format(borderAnchor(box, at))
  const same = (end === 'tail' ? edge.tail : edge.head) === view
  if (same && edge[FIELD[end]] === anchor) return false
  withGeometry(env, same ? 'Move Line End' : 'Reconnect', (b) => {
    if (!same) {
      b.set(edge, end, view)
      if (edge.model) b.set(edge.model, end === 'tail' ? 'source' : 'target', view.model)
    }
    b.set(edge, FIELD[end], anchor)
  })
  return true
}
