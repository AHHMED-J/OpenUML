/** Where a Simple Space line ends: on the border of its blocks, at any block scale, with or without an arrow. */
import { describe, expect, it } from 'vitest'
import { createDiagram, createEdge, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type Elem, type View } from '../../model'
import { FixedWidthTextMeasurer, type Rect } from '../core'
import { computeDiagramLayout } from '../layout/layoutDiagram'
import { ensureNotations } from '../notations'
import { borderPointToward } from './connections'

const EPS = 1e-6

function setup() {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const project = repository.project as Elem
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', project).diagram as Diagram
  const block = (left: number, top: number, width: number, height: number, scale = 1): View => {
    const view = createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left, top, width, height }).view as View
    if (scale !== 1) engine.transact('scale', (b) => b.set(view, 'scale', scale))
    return view
  }
  return { repository, engine, diagram, block }
}

/** Whether `p` lies on the border of `box` (on one of its four sides, within the box's extent). */
function onBorder(p: { x: number; y: number }, box: Rect): boolean {
  const inX = p.x >= box.left - EPS && p.x <= box.left + box.width + EPS
  const inY = p.y >= box.top - EPS && p.y <= box.top + box.height + EPS
  const onSide =
    (Math.abs(p.x - box.left) < EPS || Math.abs(p.x - (box.left + box.width)) < EPS) && inY ||
    (Math.abs(p.y - box.top) < EPS || Math.abs(p.y - (box.top + box.height)) < EPS) && inX
  return onSide
}

describe('a line ends on the border of its blocks', () => {
  const measurer = new FixedWidthTextMeasurer()
  // Block sizes: small, big and a block made at another scale (its strokes and text scale, its box does not).
  const cases = [
    { name: 'small block', a: [0, 0, 80, 44, 1], b: [300, 0, 80, 44, 1] },
    { name: 'big block', a: [0, 0, 640, 360, 1], b: [900, 200, 640, 360, 1] },
    { name: 'block made zoomed in', a: [0, 0, 160, 90, 0.2], b: [400, 150, 160, 90, 0.2] },
    { name: 'block made zoomed out', a: [0, 0, 320, 180, 4], b: [600, -120, 320, 180, 4] }
  ]
  for (const c of cases) {
    for (const kind of ['SimpleSpaceConnection', 'SimpleSpaceArrow'] as const) {
      it(`${c.name}, ${kind}: both ends touch the border`, () => {
        const { repository, engine, diagram, block } = setup()
        const [al, at, aw, ah, ak] = c.a as number[]
        const [bl, bt, bw, bh, bk] = c.b as number[]
        const a = block(al ?? 0, at ?? 0, aw ?? 0, ah ?? 0, ak)
        const b = block(bl ?? 0, bt ?? 0, bw ?? 0, bh ?? 0, bk)
        const edge = createEdge(engine, { kind, diagram, tail: a, head: b }).view as View
        const layout = computeDiagramLayout(diagram, repository, measurer)
        const points = layout.edges.get(edge._id)?.points ?? []
        expect(points.length).toBeGreaterThanOrEqual(2)
        const boxA = layout.nodes.get(a._id)?.box as Rect
        const boxB = layout.nodes.get(b._id)?.box as Rect
        expect(onBorder(points[0] as { x: number; y: number }, boxA)).toBe(true)
        expect(onBorder(points[points.length - 1] as { x: number; y: number }, boxB)).toBe(true)
      })
    }
  }

  it('an end pinned to an anchor stays where it was put', () => {
    const { repository, engine, diagram, block } = setup()
    const a = block(0, 0, 200, 100)
    const b = block(400, 0, 200, 100)
    const edge = createEdge(engine, { kind: 'SimpleSpaceConnection', diagram, tail: a, head: b }).view as View
    engine.transact('pin', (t) => t.set(edge, 'tailAnchor', '0.5,1'))
    const layout = computeDiagramLayout(diagram, repository, measurer)
    const first = layout.edges.get(edge._id)?.points[0]
    expect(first).toEqual({ x: 100, y: 100 })
  })
})

describe('borderPointToward', () => {
  const box: Rect = { left: 0, top: 0, width: 100, height: 50 }
  it('moves an outside point onto the side it faces', () => {
    expect(borderPointToward({ x: 120, y: 25 }, { x: 60, y: 25 }, box)).toEqual({ x: 100, y: 25 })
    expect(borderPointToward({ x: 50, y: -10 }, { x: 50, y: 25 }, box)).toEqual({ x: 50, y: 0 })
  })
  it('lands on the border of a box at any scale of the segment', () => {
    for (const k of [0.001, 1, 800]) {
      const scaled: Rect = { left: box.left * k, top: box.top * k, width: box.width * k, height: box.height * k }
      const from = { x: 100 * k + 40 * k, y: -20 * k }
      const to = { x: 30 * k, y: 60 * k }
      const p = borderPointToward(from, to, scaled)
      expect(p).not.toBeNull()
      expect(onBorder(p as { x: number; y: number }, scaled)).toBe(true)
    }
  })
  it('is null when the segment does not reach the box', () => {
    expect(borderPointToward({ x: 200, y: 200 }, { x: 150, y: 150 }, box)).toBeNull()
  })
})
