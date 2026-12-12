/**
 * Repeated pastes in a Simple Space go in a cascade: each copy one step (constant on screen) down and
 * to the right of the one before; a new copy or another action starts again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandRegistry, createDiagram, createEdge, createNode } from '../../commands'
import { isKindOf, type Diagram, type Elem, type NodeView, type View } from '../../model'
import { innerDiagramOf } from '../../model/factories-simplespace'
import { projectStore } from '../../store'
import { copySelection, DiagramCommandIds, pasteClipboard, registerDiagramCommands } from '../commands'
import { setActiveEditor } from '../editor/activeEditor'
import { moveSelection } from '../editor/actions'
import { getTextMeasurer } from '../layout/measurer'
import { ensureNotations } from '../notations'
import { CASCADE_STEP_PX } from '../pasteCascade'

let zoom = 1
let viewRect = { left: 0, top: 0, width: 1200, height: 800 }

function editorFor(diagram: Diagram): void {
  setActiveEditor({
    diagramId: diagram._id,
    viewportCenter: () => ({ x: viewRect.left + viewRect.width / 2, y: viewRect.top + viewRect.height / 2 }),
    viewport: () => ({ rect: viewRect, zoom }),
    fitToWindow: () => undefined,
    zoomKeepingCenter: () => undefined,
    zoomToView: () => undefined,
    acceptsPictures: () => false,
    pasteImage: () => undefined,
    openQuickEdit: () => undefined,
    focus: () => undefined
  })
}

function setup() {
  ensureNotations()
  projectStore.getState().newProject()
  const store = projectStore.getState()
  const diagram = createDiagram(store.engine, 'SimpleSpaceDiagram', store.project as Elem).diagram as Diagram
  store.openDiagram(diagram._id)
  editorFor(diagram)
  const engine = () => projectStore.getState().engine
  const block = (d: Diagram, left: number, top: number): NodeView =>
    createNode(engine(), { kind: 'SimpleSpaceBlock', diagram: d, left, top, width: 160, height: 90 }).view as NodeView
  const copy = (views: readonly View[]) => {
    projectStore.getState().select({ views: views.map((v) => v._id) })
    expect(copySelection()).toBe(true)
  }
  const paste = async (): Promise<View[]> => (await pasteClipboard()).map((id) => projectStore.getState().repository.get(id) as View)
  return { diagram, engine, block, copy, paste }
}

const corner = (v: View | undefined) => ({ x: (v as NodeView).left, y: (v as NodeView).top })

describe('pasting in a cascade', () => {
  let dispose: () => void = () => undefined
  beforeEach(() => {
    zoom = 1
    viewRect = { left: 0, top: 0, width: 1200, height: 800 }
    // The system clipboard cannot be read in tests: the in-memory copy is pasted.
    vi.stubGlobal('navigator', { clipboard: { readText: async () => Promise.reject(new Error('denied')), writeText: async () => undefined } })
    dispose = registerDiagramCommands(new CommandRegistry(), { getZoom: () => zoom, setZoom: () => undefined, canHostView: () => true, notify: () => undefined })
  })
  afterEach(() => {
    dispose()
    setActiveEditor(null)
    vi.unstubAllGlobals()
  })

  it('puts the 1st, 2nd and 3rd paste one, two and three steps from the original', async () => {
    const t = setup()
    const a = t.block(t.diagram, 100, 100)
    t.copy([a])
    const pasted = [...(await t.paste()), ...(await t.paste()), ...(await t.paste())]
    const s = CASCADE_STEP_PX
    expect(pasted.map(corner)).toEqual([1, 2, 3].map((n) => ({ x: 100 + n * s, y: 100 + n * s })))
    // Each copy is in front of the one before (drawn later).
    const order = t.diagram.ownedViews.map((v) => v._id)
    expect(pasted.map((v) => order.indexOf(v._id))).toEqual([...pasted.map((v) => order.indexOf(v._id))].sort((x, y) => x - y))
  })

  it('keeps the step constant on screen: half the diagram units at 200%', async () => {
    zoom = 2
    const t = setup()
    const a = t.block(t.diagram, 100, 100)
    t.copy([a])
    const [p1] = await t.paste()
    const [p2] = await t.paste()
    const s = CASCADE_STEP_PX / 2
    expect(corner(p1)).toEqual({ x: 100 + s, y: 100 + s })
    expect(corner(p2)).toEqual({ x: 100 + 2 * s, y: 100 + 2 * s })
  })

  it('moves several pasted blocks as a group, keeping their places and the line between the copies', async () => {
    const t = setup()
    const a = t.block(t.diagram, 100, 100)
    const b = t.block(t.diagram, 400, 300)
    const line = createEdge(t.engine(), { kind: 'SimpleSpaceConnection', diagram: t.diagram, tail: a, head: b }).view as View
    t.copy([a, b, line])
    await t.paste()
    const second = await t.paste()
    const blocks = second.filter((v) => !isKindOf(v, 'EdgeView'))
    const s = CASCADE_STEP_PX * 2
    expect(blocks.map(corner)).toEqual([
      { x: 100 + s, y: 100 + s },
      { x: 400 + s, y: 300 + s }
    ])
    const pastedLine = second.find((v) => isKindOf(v, 'EdgeView')) as View
    expect(blocks).toContain(pastedLine['tail'])
    expect(blocks).toContain(pastedLine['head'])
  })

  it('starts again after a new copy', async () => {
    const t = setup()
    const a = t.block(t.diagram, 100, 100)
    t.copy([a])
    await t.paste()
    await t.paste()
    t.copy([a])
    const [p] = await t.paste()
    expect(corner(p)).toEqual({ x: 100 + CASCADE_STEP_PX, y: 100 + CASCADE_STEP_PX })
  })

  it('starts again after another action (a move)', async () => {
    const t = setup()
    const a = t.block(t.diagram, 100, 100)
    t.copy([a])
    await t.paste()
    const [p2] = await t.paste()
    moveSelection({ engine: t.engine(), diagram: t.diagram, measurer: getTextMeasurer() }, [(p2 as View)._id], 300, 0)
    const [p3] = await t.paste()
    expect(corner(p3)).toEqual({ x: 100 + CASCADE_STEP_PX, y: 100 + CASCADE_STEP_PX })
  })

  it('pastes into the middle of the view when the original is not in view, then cascades from there', async () => {
    const t = setup()
    const a = t.block(t.diagram, 100, 100)
    t.copy([a])
    viewRect = { left: 2000, top: 2000, width: 1200, height: 800 }
    const [p1] = await t.paste()
    const [p2] = await t.paste()
    // The block is 160 x 90: centered on (2600, 2400).
    expect(corner(p1)).toEqual({ x: 2600 - 80, y: 2400 - 45 })
    expect(corner(p2)).toEqual({ x: 2600 - 80 + CASCADE_STEP_PX, y: 2400 - 45 + CASCADE_STEP_PX })
  })

  it('cascades in another space too, inside the canvas, and each copy has its own inside', async () => {
    const t = setup()
    const a = t.block(t.diagram, 100, 100)
    const holder = t.block(t.diagram, 600, 100)
    t.copy([a])
    const inner = innerDiagramOf(holder.model as Elem) as Diagram
    projectStore.getState().openDiagram(inner._id)
    editorFor(inner)
    viewRect = { left: 0, top: 0, width: 300, height: 200 }
    const [p1] = await t.paste()
    const [p2] = await t.paste()
    expect(p1?._parent).toBe(inner)
    expect(corner(p1)).toEqual({ x: 150 - 80, y: 100 - 45 })
    expect(corner(p2)).toEqual({ x: 150 - 80 + CASCADE_STEP_PX, y: 100 - 45 + CASCADE_STEP_PX })
    for (const p of [p1, p2]) {
      expect(corner(p).x).toBeGreaterThanOrEqual(0)
      expect(corner(p).y).toBeGreaterThanOrEqual(0)
    }
    expect(innerDiagramOf(p1?.model)).not.toBe(innerDiagramOf(p2?.model))
    expect(innerDiagramOf(p1?.model)).not.toBe(innerDiagramOf(a.model))
  })

  it('duplicate moves the copy one step on screen', async () => {
    zoom = 0.5
    const t = setup()
    const a = t.block(t.diagram, 100, 100)
    projectStore.getState().select({ views: [a._id] })
    const registry = new CommandRegistry()
    const off = registerDiagramCommands(registry, { getZoom: () => zoom, setZoom: () => undefined })
    try {
      await registry.execute(DiagramCommandIds.duplicate)
      await registry.execute(DiagramCommandIds.duplicate)
    } finally {
      off()
    }
    const s = CASCADE_STEP_PX / 0.5
    const copies = t.diagram.ownedViews.filter((v) => v !== a)
    expect(copies.map(corner)).toEqual([
      { x: 100 + s, y: 100 + s },
      { x: 100 + 2 * s, y: 100 + 2 * s }
    ])
  })
})
