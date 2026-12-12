/**
 * A line tool pressed on a line starts a branch from it: the press finds that line (not a block) and the
 * join point sits on the line, both for a horizontal line and for a diagonal one.
 */
import { it, expect } from 'vitest'
import { createDiagram, createEdge, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type EdgeView, type Elem, type View } from '../../model'
import { FixedWidthTextMeasurer } from '../core'
import { computeDiagramLayout } from '../layout/layoutDiagram'
import { ensureNotations } from '../notations'
import { hooksFor } from '../editor/actions'
import { junctionOn } from './connections'
import './index'

it('a press on a horizontal or diagonal line finds that line and its join point', () => {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const project = repository.project as Elem
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', project).diagram as Diagram
  const block = (left: number, top: number): View => createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left, top, width: 160, height: 90 }).view as View
  const line = (tail: View, head: View): EdgeView => createEdge(engine, { kind: 'SimpleSpaceConnection', diagram, tail, head }).view as EdgeView
  const a = block(0, 0)
  const b = block(400, 0)
  const trunk = line(a, b)
  const layout = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer())
  const hooks = hooksFor(diagram)
  const trunkPoints = layout.edges.get(trunk._id)?.points ?? []
  const mid = { x: 280, y: 45 }
  expect(hooks?.pickReconnect?.(layout, mid)).toBe(trunk._id)
  expect(junctionOn(trunkPoints, mid)?.x).toBeCloseTo(280, 3)

  const c = block(200, 300)
  const diagonal = line(a, c)
  const layout2 = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer())
  const pts = layout2.edges.get(diagonal._id)?.points ?? []
  const first = pts[0]
  const last = pts[pts.length - 1]
  if (!first || !last) throw new Error('no route')
  const onLine = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 }
  expect(hooks?.pickReconnect?.(layout2, onLine)).toBe(diagonal._id)
  const join = junctionOn(pts, onLine)
  expect(join && Math.hypot(join.x - onLine.x, join.y - onLine.y)).toBeLessThan(1e-3)
})
