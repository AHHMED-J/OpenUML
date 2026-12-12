/**
 * A branch of a T: a line that hangs on another line (its start is on that line, at the column of its
 * block), stays vertical, and stays on the line's extent. Saved as a plain anchor, so old files still open.
 */
import { describe, expect, it } from 'vitest'
import { createDiagram, createEdge, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type EdgeView, type Elem, type View } from '../../model'
import { readMdj, writeMdj } from '../../format/mdj'
import { FixedWidthTextMeasurer } from '../core'
import { computeDiagramLayout } from '../layout/layoutDiagram'
import { ensureNotations } from '../notations'
import { dependsOn, hangsOn, junctionOn, lineUnder, mayHangOn } from './connections'
import { hooksFor } from '../editor/actions'
import { reconnectEnd } from '../editor/actions'
import { canConnectSimpleSpace } from '../../model/factories-simplespace'
import { deleteViews } from '../editor/actions'

const measurer = new FixedWidthTextMeasurer()

function setup() {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const project = repository.project as Elem
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', project).diagram as Diagram
  const block = (left: number, top: number): View => createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left, top, width: 160, height: 90 }).view as View
  const line = (tail: View, head: View): EdgeView => createEdge(engine, { kind: 'SimpleSpaceConnection', diagram, tail, head }).view as EdgeView
  const layout = () => computeDiagramLayout(diagram, repository, measurer)
  return { repository, engine, diagram, project, block, line, layout }
}

/** A T: A—B horizontal (A's center y = B's = 45), block C below, its branch hangs on A—B. */
function tee() {
  const t = setup()
  const a = t.block(0, 0)
  const b = t.block(400, 0)
  const trunk = t.line(a, b)
  const c = t.block(200, 200) // center x = 280
  const branch = t.line(a, c) // saved with a block end (the old reading); its start is set to the trunk
  t.engine.transact('hang', (bl) => bl.set(branch, 'tailAnchor', `on:${trunk._id}`))
  return { ...t, a, b, c, trunk, branch }
}

const start = (t: ReturnType<typeof tee>) => t.layout().edges.get(t.branch._id)?.points[0]
const end = (t: ReturnType<typeof tee>) => {
  const points = t.layout().edges.get(t.branch._id)?.points ?? []
  return points[points.length - 1]
}

describe('a branch of a T', () => {
  it('starts on the line, at the column of its block', () => {
    const t = tee()
    expect(start(t)?.x).toBeCloseTo(280, 3)
    expect(start(t)?.y).toBeCloseTo(45, 3)
  })

  it('stays vertical: its end is in the same column', () => {
    const t = tee()
    expect(end(t)?.x).toBeCloseTo(280, 3)
  })

  it('leaves the line for the outline of A when its block is far to the left', () => {
    const t = tee()
    t.engine.transact('move c', (bl) => bl.set(t.c, 'left', -600))
    // A spans x 0..160, y 0..90: the branch starts at the middle of A's left side, not on the line or a corner.
    expect(start(t)?.x).toBeCloseTo(0, 3)
    expect(start(t)?.y).toBeCloseTo(45, 3)
    // It ends at the middle of C's right side (C spans x -600..-440, y 200..290): never on a corner.
    expect(end(t)?.x).toBeCloseTo(-440, 3)
    expect(end(t)?.y).toBeCloseTo(245, 3)
  })

  it('leaves the line for the outline of B when its block is far to the right', () => {
    const t = tee()
    t.engine.transact('move c', (bl) => bl.set(t.c, 'left', 900))
    // B spans x 400..560: the branch starts on B's right border.
    expect(start(t)?.x).toBeCloseTo(560, 3)
  })

  it('moving its block up or down only changes the length of the branch', () => {
    const t = tee()
    const before = start(t)
    t.engine.transact('move c', (bl) => bl.set(t.c, 'top', 400))
    expect(start(t)?.x).toBeCloseTo(before?.x ?? 0, 3)
    expect(start(t)?.y).toBeCloseTo(before?.y ?? 0, 3)
    expect(end(t)?.x).toBeCloseTo(280, 3)
  })

  it('leaves the line when its column falls outside it, and returns when it is back inside', () => {
    const t = tee()
    // B moved left to 200: the line now spans x 160..200, and C's column (280) is outside it.
    t.engine.transact('move b', (bl) => bl.set(t.b, 'left', 200))
    expect(start(t)?.y).toBeCloseTo(90, 3) // B's bottom border, not the line (y 45)
    // B back to 400: the span covers C's column again, so the branch hangs on the line, vertical.
    t.engine.transact('move b', (bl) => bl.set(t.b, 'left', 400))
    expect(start(t)?.x).toBeCloseTo(280, 3)
    expect(start(t)?.y).toBeCloseTo(45, 3)
    expect(end(t)?.x).toBeCloseTo(280, 3)
  })

  it('a branch dragged off its line is detached: it stays a free line from the release point', () => {
    const t = tee()
    const env = { engine: t.engine, diagram: t.diagram, measurer }
    expect(hooksFor(t.diagram)?.detachEnd?.(env, t.branch._id, 'tail', { x: 300, y: 150 })).toBe(true)
    expect(start(t)?.x).toBeCloseTo(300, 2)
    expect(start(t)?.y).toBeCloseTo(150, 2)
    expect(hangsOn(t.branch)).toBeNull()
  })

  it('refuses a cycle: a line cannot hang on a branch of itself', () => {
    const t = tee()
    const ctx = { repository: t.repository }
    expect(mayHangOn(t.branch, t.branch, ctx)).toBe(false)
    expect(mayHangOn(t.trunk, t.branch, ctx)).toBe(false)
    expect(dependsOn(t.branch, t.trunk._id, ctx)).toBe(true)
    expect(mayHangOn(t.branch, t.trunk, ctx)).toBe(true)
  })

  it('without its line, a branch routes like a plain line (nothing is lost)', () => {
    const t = tee()
    t.engine.transact('lose line', (bl) => bl.set(t.branch, 'tailAnchor', 'on:missing-line'))
    const points = t.layout().edges.get(t.branch._id)?.points ?? []
    expect(points.length).toBeGreaterThanOrEqual(2)
  })

  it('saves and reopens with the branch still hanging on its line', () => {
    const t = tee()
    const text = writeMdj(t.project)
    const { repository } = readMdj(text)
    const reopened = repository.get(t.branch._id) as EdgeView
    expect(reopened['tailAnchor']).toBe(`on:${t.trunk._id}`)
  })

  it('undo puts the branch back on its block', () => {
    const t = tee()
    expect(t.branch['tailAnchor']).toBe(`on:${t.trunk._id}`)
    t.engine.undo()
    expect(t.branch['tailAnchor']).not.toBe(`on:${t.trunk._id}`)
  })

  it('deleting its line frees the branch: it stays where it started, and no longer follows the blocks', () => {
    const t = tee()
    const env = { engine: t.engine, diagram: t.diagram, measurer }
    deleteViews(env, [t.trunk._id])
    expect(t.repository.get(t.branch._id)).toBeDefined()
    expect(t.repository.get(t.trunk._id)).toBeUndefined()
    expect(start(t)?.x).toBeCloseTo(280, 2)
    expect(start(t)?.y).toBeCloseTo(45, 2)
    // Moving the blocks no longer moves the freed start.
    t.engine.transact('move a', (bl) => bl.set(t.a, 'top', 120))
    expect(start(t)?.x).toBeCloseTo(280, 2)
    expect(start(t)?.y).toBeCloseTo(45, 2)
  })

  it('undo of the deletion brings the line and the branch back on it', () => {
    const t = tee()
    const env = { engine: t.engine, diagram: t.diagram, measurer }
    deleteViews(env, [t.trunk._id])
    t.engine.undo()
    expect(t.branch['tailAnchor']).toBe(`on:${t.trunk._id}`)
  })

  it('dropping a line end on another line hangs it as a branch', () => {
    const t = setup()
    const a = t.block(0, 0)
    const b = t.block(400, 0)
    const trunk = t.line(a, b)
    const c = t.block(200, 200)
    const branch = t.line(a, c)
    const env = { engine: t.engine, diagram: t.diagram, measurer }
    expect(reconnectEnd(env, branch._id, 'tail', trunk._id, { x: 280, y: 45 })).toBe(true)
    expect(branch['tailAnchor']).toBe(`on:${trunk._id}`)
    const start = t.layout().edges.get(branch._id)?.points[0]
    expect(start?.x).toBeCloseTo(280, 2)
  })

  it('a line cannot hang on itself, and the head end cannot hang on a line', () => {
    const t = setup()
    const a = t.block(0, 0)
    const b = t.block(400, 0)
    const trunk = t.line(a, b)
    const c = t.block(200, 200)
    const branch = t.line(a, c)
    const env = { engine: t.engine, diagram: t.diagram, measurer }
    expect(reconnectEnd(env, trunk._id, 'tail', trunk._id, { x: 280, y: 45 })).toBe(false)
    expect(reconnectEnd(env, branch._id, 'head', trunk._id, { x: 280, y: 45 })).toBe(false)
  })

  it('a dropped point finds the line under it, and blocks still connect as before', () => {
    const t = tee()
    const layout = t.layout()
    expect(lineUnder(layout, { x: 280, y: 45 })).toBe(t.trunk._id)
    expect(lineUnder(layout, { x: 280, y: 400 })).toBeNull()
    expect(canConnectSimpleSpace(t.a, t.c)).toBe(true)
    expect(canConnectSimpleSpace(t.trunk, t.trunk)).toBe(false)
  })

  it('a line tool started on a line and released on a block makes a branch on that line', () => {
    const t = tee()
    const env = { engine: t.engine, diagram: t.diagram, measurer }
    const layout = t.layout()
    const made = hooksFor(t.diagram)?.createEdge?.(env, layout, { kind: 'SimpleSpaceConnection' } as never, t.trunk._id, t.c._id, { x: 280, y: 45 }, { x: 280, y: 245 })
    expect(made).toBeTruthy()
    const created = t.repository.get(made as string) as EdgeView
    expect(created['tailAnchor']).toBe(`on:${t.trunk._id}`)
    expect(created.head).toBe(t.c)
    const start = t.layout().edges.get(created._id)?.points[0]
    expect(start?.x).toBeCloseTo(280, 2)
  })

  it('a block tool released on a line makes a branch on that line', () => {
    const t = tee()
    const env = { engine: t.engine, diagram: t.diagram, measurer }
    const d = t.block(200, 200)
    const made = hooksFor(t.diagram)?.createEdge?.(env, t.layout(), { kind: 'SimpleSpaceArrow' } as never, d._id, null, { x: 280, y: 245 }, { x: 280, y: 45 })
    expect(made).toBeTruthy()
    const created = t.repository.get(made as string) as EdgeView
    expect(created['tailAnchor']).toBe(`on:${t.trunk._id}`)
    expect(created.head).toBe(d)
  })

  it('a block released on empty canvas makes no line', () => {
    const t = tee()
    const env = { engine: t.engine, diagram: t.diagram, measurer }
    const d = t.block(200, 200)
    const made = hooksFor(t.diagram)?.createEdge?.(env, t.layout(), { kind: 'SimpleSpaceConnection' } as never, d._id, null, { x: 280, y: 245 }, { x: 900, y: 900 })
    expect(made).toBeUndefined()
  })

  it('the join point is on the line, at the column of the pointer, clamped to the line', () => {
    const t = tee()
    const line = t.layout().edges.get(t.trunk._id)?.points ?? []
    expect(junctionOn(line, { x: 300, y: 80 })?.y).toBeCloseTo(45, 3)
    expect(junctionOn(line, { x: 300, y: 80 })?.x).toBeCloseTo(300, 3)
    expect(junctionOn(line, { x: 9000, y: 80 })?.x).toBeCloseTo(400, 3)
  })

  it('a branch started on a line and released on empty canvas makes nothing (no free line from the block)', () => {
    const t = tee()
    const env = { engine: t.engine, diagram: t.diagram, measurer }
    const before = t.repository.get(t.trunk._id) ? [...t.diagram.ownedViews].length : 0
    const made = hooksFor(t.diagram)?.createEdge?.(env, t.layout(), { kind: 'SimpleSpaceConnection' } as never, t.trunk._id, null, { x: 280, y: 45 }, { x: 900, y: 900 })
    expect(made).toBeNull()
    expect([...t.diagram.ownedViews].length).toBe(before)
  })
})
