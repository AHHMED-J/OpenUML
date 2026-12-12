/**
 * Walking a Simple Space with the arrow keys: from the selected block to the connected block that lies
 * in the direction of the key (a line works both ways, whichever way its arrow points). With no
 * connected block that way, to the nearest block in that direction, so every block can be reached.
 */
import type { Diagram, NodeView, View } from '../../model'
import { isKindOf } from '../../model'

export type FlowDirection = 'left' | 'right' | 'up' | 'down'

const UNIT: Record<FlowDirection, { x: number; y: number }> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 } }
/** How far off the key's direction a block may lie: cos 60° for any block, cos 72° for a connected one. */
const MIN_COS = 0.5
const MIN_COS_CONNECTED = 0.3

function blocksOf(diagram: Diagram): NodeView[] {
  return (diagram.ownedViews ?? []).filter((v): v is NodeView => v._type === 'SimpleSpaceBlockView')
}

const centerOf = (v: NodeView): { x: number; y: number } => ({ x: (v.left ?? 0) + (v.width ?? 0) / 2, y: (v.top ?? 0) + (v.height ?? 0) / 2 })

/** The block to select for `dir` from `fromId` (null = nothing selected: the top left block), or null when there is none. */
export function flowTarget(diagram: Diagram, fromId: string | null, dir: FlowDirection): NodeView | null {
  const blocks = blocksOf(diagram)
  const from = blocks.find((b) => b._id === fromId)
  if (!from) return [...blocks].sort((a, b) => (a.top ?? 0) - (b.top ?? 0) || (a.left ?? 0) - (b.left ?? 0))[0] ?? null
  const origin = centerOf(from)
  const d = UNIT[dir]
  const pick = (candidates: NodeView[], minCos: number): NodeView | null => {
    let best: NodeView | null = null
    let bestScore = Infinity
    for (const c of candidates) {
      if (c === from) continue
      const p = centerOf(c)
      const dx = p.x - origin.x
      const dy = p.y - origin.y
      const dist = Math.hypot(dx, dy)
      if (dist === 0) continue
      const cos = (dx * d.x + dy * d.y) / dist
      if (cos < minCos) continue
      // Closer and more in line with the key is better.
      const score = dist * (1.6 - cos)
      if (score < bestScore) {
        best = c
        bestScore = score
      }
    }
    return best
  }
  const connected: NodeView[] = []
  for (const v of diagram.ownedViews ?? []) {
    const e = v as View & { tail?: View | null; head?: View | null }
    if (!isKindOf(e, 'EdgeView')) continue
    if (e.tail === from && e.head) connected.push(e.head as NodeView)
    else if (e.head === from && e.tail) connected.push(e.tail as NodeView)
  }
  return pick(connected, MIN_COS_CONNECTED) ?? pick(blocks, MIN_COS)
}
