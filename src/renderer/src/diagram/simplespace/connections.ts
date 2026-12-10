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

/** The route of a connection: the automatic one with its ends on the blocks' borders, or at their pinned anchors. */
export function routeConnection(edge: EdgeView, ctx: LayoutContext): RoutedEdge {
  const routed = routeEdgeView(edge, ctx)
  const points = [...routed.points]
  if (points.length < 2) return routed
  for (const end of ['tail', 'head'] as const) {
    const anchor = parseAnchor(edge[FIELD[end]])
    const block = edge[end]
    const box = block ? ctx.nodeLayout(block._id)?.box : undefined
    if (!box) continue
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
