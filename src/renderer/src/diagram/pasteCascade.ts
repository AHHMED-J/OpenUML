/**
 * Where repeated pastes go in a Simple Space: in a cascade, each copy one step down and to the right of
 * the one before, so the edges of the earlier copies stay visible.
 *
 * - The step is constant on screen (`CASCADE_STEP_PX` at any zoom), so it is a step of
 *   `CASCADE_STEP_PX / zoom` diagram units.
 * - The first paste goes one step from the copied views when they are on this diagram and in view;
 *   otherwise in the middle of the visible area. Each later paste of the same copy goes one more step.
 * - The count starts again when something else is copied, another diagram is pasted into, or the
 *   model changed since the last paste (another action, such as a move or an undo).
 * - Several views pasted together keep their places relative to each other: only the group's center
 *   is placed (see `pasteViews`).
 */
import type { Point, Rect } from './core'
import type { ViewClipboardPayload } from './clipboard'

/** The cascade step on screen, in pixels. */
export const CASCADE_STEP_PX = 16

interface CascadeState {
  readonly key: string
  readonly diagramId: string
  /** The model state right after the last paste (a change since then restarts the cascade). */
  readonly mark: string
  /** Center of the first paste (diagram units). */
  readonly first: Point
  /** Pastes so far. */
  readonly count: number
}

let last: CascadeState | null = null

/** Forgets the cascade (a new copy). */
export function resetCascade(): void {
  last = null
}

/** What identifies a copy: the copied views and where they were. */
function keyOf(payload: ViewClipboardPayload): string {
  const ids = payload.views.map((v) => String(v['_id'])).join(',')
  return `${payload.diagramId ?? ''}|${ids}|${JSON.stringify(payload.bounds)}`
}

function centerOf(r: Rect): Point {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

function contains(r: Rect, p: Point): boolean {
  return p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height
}

export interface CascadeInput {
  readonly payload: ViewClipboardPayload
  readonly diagramId: string
  /** The model state now (see `CascadeState.mark`). */
  readonly mark: string
  /** The visible area (diagram units) and the zoom. */
  readonly viewport: { readonly rect: Rect; readonly zoom: number }
}

/** The center for the next paste of `payload`; call `pasted` with the model state once it is pasted. */
export function nextPasteCenter(input: CascadeInput): { center: Point; pasted: (mark: string) => void } {
  const { payload, diagramId, viewport } = input
  const step = CASCADE_STEP_PX / (viewport.zoom > 0 ? viewport.zoom : 1)
  const key = keyOf(payload)
  const goesOn = last !== null && last.key === key && last.diagramId === diagramId && last.mark === input.mark
  const prior = goesOn ? (last as CascadeState) : null
  const count = (prior?.count ?? 0) + 1
  let first = prior?.first
  if (!first) {
    const b = payload.bounds
    const origin = b && payload.diagramId === diagramId && contains(viewport.rect, centerOf(b)) ? centerOf(b) : null
    first = origin ? { x: origin.x + step, y: origin.y + step } : centerOf(viewport.rect)
  }
  const center = { x: first.x + step * (count - 1), y: first.y + step * (count - 1) }
  const start = first
  return { center, pasted: (mark) => void (last = { key, diagramId, mark, first: start, count }) }
}
