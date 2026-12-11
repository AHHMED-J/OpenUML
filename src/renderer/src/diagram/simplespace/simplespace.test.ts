/** Simple Space: creating a space, blocks and connections, nesting, navigation and the `.mdj` round trip. */
import { describe, expect, it } from 'vitest'
import { createDiagram, createEdge, createNode, ModelEngine } from '../../commands'
import { readMdj, validateModel, writeMdj } from '../../format'
import {
  canConnect,
  createDefaultProject,
  innerDiagramOf,
  isKindOf,
  Repository,
  simpleSpaceOf,
  walk,
  type Diagram,
  type Elem,
  type Font,
  type EdgeView as EdgeViewLike,
  type NodeView,
  type View
} from '../../model'
import { addDiagramItemsFor } from '../../ui/modelActions'
import { explorerChildren, searchTree } from '../../ui/explorer/tree'
import { palettesFor } from '../../ui/toolbox/palettes'
import { DEFAULT_FONT, FixedWidthTextMeasurer } from '../core'
import { computeDiagramLayout } from '../layout/layoutDiagram'
import { blockTextSize, drawnTextSize, isAutoTextSize, storedTextSize, type BlockData } from './layout'
import { imageOf } from './image'
import { borderAnchor, parseAnchor } from './connections'
import { reconnectEnd } from '../editor/actions'
import { ensureNotations } from '../notations'
import { crumbsOf, isSimpleSpaceDiagram, openTargetOf, parentDiagramOf } from './navigation'
import { simpleSpaceTitle } from '../../model'

function setup() {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const project = repository.project as Elem
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', project).diagram
  const block = (d: Diagram, left: number, top: number): View => createNode(engine, { kind: 'SimpleSpaceBlock', diagram: d, left, top }).view as View
  return { repository, engine, project, diagram, block }
}

describe('creating a space', () => {
  it('puts a space with its empty diagram under the project', () => {
    const { project, diagram } = setup()
    expect(diagram._type).toBe('SimpleSpaceDiagram')
    expect(diagram.ownedViews).toEqual([])
    const space = simpleSpaceOf(diagram) as Elem
    expect(isKindOf(space, 'SimpleSpaceSpace')).toBe(true)
    expect(space._parent).toBe(project)
    expect(isSimpleSpaceDiagram(diagram)).toBe(true)
  })

  it('is offered by Add Diagram on a project', () => {
    const { project } = setup()
    expect(addDiagramItemsFor(project).map((i) => i.kind)).toContain('SimpleSpaceDiagram')
  })

  it('is not part of the Model Explorer or its search', () => {
    const { project, block, diagram } = setup()
    block(diagram, 0, 0)
    expect(explorerChildren(project).map((e) => e._type)).not.toContain('SimpleSpaceSpace')
    expect(searchTree(project, 'Block')).toEqual([])
    expect(searchTree(project, 'Space')).toEqual([])
  })

  it('has its own tools and no annotations', () => {
    const ids = palettesFor('SimpleSpaceDiagram').flatMap((g) => g.items.map((i) => i.id))
    expect(ids).toEqual(['simplespace-block', 'simplespace-square', 'simplespace-note', 'simplespace-connection', 'simplespace-arrow'])
    expect(palettesFor('UMLClassDiagram').flatMap((g) => g.items.map((i) => i.id))).not.toContain('simplespace-block')
  })
})

describe('blocks and connections', () => {
  it('a block is a model element in the space with an inner diagram', () => {
    const { diagram, block } = setup()
    const view = block(diagram, 40, 60) as NodeView
    const model = view.model as Elem
    expect(model._type).toBe('SimpleSpaceBlock')
    // A new block has no title until one is typed.
    expect(model['name']).toBe('')
    expect(simpleSpaceOf(diagram)?.['blocks']).toContain(model)
    expect([view.left, view.top, view.width, view.height]).toEqual([40, 60, 160, 90])
    const inner = innerDiagramOf(model) as Diagram
    expect(inner._type).toBe('SimpleSpaceDiagram')
    expect(inner._parent).toBe(model)
  })

  it('new blocks have no title, and a block without one is named by its paragraph in the breadcrumb', () => {
    const { diagram, block } = setup()
    block(diagram, 0, 0)
    expect(block(diagram, 200, 0).model?.['name']).toBe('')
    const named = block(diagram, 400, 0).model as Elem
    expect(simpleSpaceTitle(innerDiagramOf(named) as Elem)).toBe('Block')
    named['body'] = 'Shipping plan for the spring release of the product line'
    const cut = simpleSpaceTitle(innerDiagramOf(named) as Elem)
    expect(cut.endsWith('…')).toBe(true)
    expect(cut).toBe(String(named['body']).slice(0, 40) + '…')
  })

  it('connects two blocks with or without an arrow', () => {
    const { engine, diagram, block } = setup()
    const a = block(diagram, 0, 0)
    const b = block(diagram, 300, 0)
    const line = createEdge(engine, { kind: 'SimpleSpaceConnection', diagram, tail: a, head: b }).view as View
    const arrow = createEdge(engine, { kind: 'SimpleSpaceArrow', diagram, tail: a, head: b }).view as View
    expect(line.model?.['showArrow']).toBe(false)
    expect(arrow.model?.['showArrow']).toBe(true)
    expect(line.model?.['source']).toBe(a.model)
    expect(simpleSpaceOf(diagram)?.['connections']).toHaveLength(2)
  })

  it('only joins blocks of the same level, and not a block to itself', () => {
    const { engine, diagram, block } = setup()
    const a = block(diagram, 0, 0)
    const b = block(diagram, 300, 0)
    const inside = block(innerDiagramOf(a.model) as Diagram, 0, 0)
    expect(canConnect('SimpleSpaceArrow', a, b)).toBe(true)
    expect(canConnect('SimpleSpaceArrow', a, a)).toBe(false)
    expect(canConnect('SimpleSpaceArrow', a, inside)).toBe(false)
    expect(() => createEdge(engine, { kind: 'SimpleSpaceArrow', diagram, tail: a, head: inside })).toThrow()
  })

  it('draws the arrow head only when the connection has an arrow', () => {
    const { engine, diagram, block, repository } = setup()
    const a = block(diagram, 0, 0)
    const b = block(diagram, 300, 0)
    const line = createEdge(engine, { kind: 'SimpleSpaceConnection', diagram, tail: a, head: b }).view as View
    const arrow = createEdge(engine, { kind: 'SimpleSpaceArrow', diagram, tail: a, head: b }).view as View
    const layout = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer())
    expect(layout.edges.get(line._id)?.headEnd.style).toBe('flat')
    expect(layout.edges.get(arrow._id)?.headEnd.style).toBe('solidArrow')
  })

  it('wraps long text inside the block, and the block keeps its size', () => {
    const { engine, diagram, block, repository } = setup()
    const a = block(diagram, 0, 0)
    engine.transact('Rename', (b) => b.set(a.model as Elem, 'name', Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')))
    const layout = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer())
    const node = layout.nodes.get(a._id)
    const lines = (node?.data as BlockData).lines
    expect(lines.length).toBeGreaterThan(1)
    // Every line sits inside the block's width and height.
    for (const line of lines) {
      expect(line.box.left).toBeGreaterThanOrEqual(node?.box.left ?? 0)
      expect(line.box.left + line.box.width).toBeLessThanOrEqual((node?.box.left ?? 0) + (node?.box.width ?? 0))
    }
    const bottom = Math.max(...lines.map((l) => l.box.top + l.box.height))
    expect(bottom).toBeLessThanOrEqual((node?.box.top ?? 0) + (node?.box.height ?? 0))
    expect(node?.box.height).toBe(90)
  })
})

describe('block text and corners', () => {
  const layoutOf = (setup0: ReturnType<typeof setup>, view: View) => computeDiagramLayout(setup0.diagram, setup0.repository, new FixedWidthTextMeasurer()).nodes.get(view._id)!

  it('has a rounded and a square block', () => {
    const t = setup()
    const round = createNode(t.engine, { kind: 'SimpleSpaceBlock', diagram: t.diagram, left: 0, top: 0 }).view as View
    const square = createNode(t.engine, { kind: 'SimpleSpaceSquareBlock', diagram: t.diagram, left: 300, top: 0 }).view as View
    expect(round.model?.['square']).toBe(false)
    expect(square.model?.['square']).toBe(true)
    expect((layoutOf(t, round).data as BlockData).square).toBe(false)
    expect((layoutOf(t, square).data as BlockData).square).toBe(true)
  })

  it('shows a title, a title and a paragraph, or only a paragraph', () => {
    const t = setup()
    const v = t.block(t.diagram, 0, 0)
    const model = v.model as Elem
    const lines = () => (layoutOf(t, v).data as BlockData).lines
    expect(lines()).toEqual([])
    t.engine.transact('Text', (b) => b.set(model, 'name', 'Intro'))
    expect(lines().map((l) => l.text)).toEqual(['Intro'])
    t.engine.transact('Text', (b) => b.set(model, 'body', 'A paragraph'))
    const both = lines()
    // The paragraph may take several lines (it fills the block): the words are the same.
    expect(both.map((l) => l.text).join(' ')).toBe('Intro A paragraph')
    expect(both[0]?.text).toBe('Intro')
    expect(both[0]?.font.style).not.toBe(both[1]?.font.style)
    t.engine.transact('Text', (b) => b.set(model, 'name', ''))
    expect(lines().map((l) => l.text).join(' ')).toBe('A paragraph')
  })

  it('edits in place: the title, or the paragraph once there is one', () => {
    const t = setup()
    const v = t.block(t.diagram, 0, 0)
    const regions = () => layoutOf(t, v).regions
    // A new block: its (empty) title, and a paragraph in the same place that Enter on the title opens.
    expect(regions().map((r) => r.target.kind)).toEqual(['custom', 'field'])
    expect(regions()[0]?.inPlace).toBeDefined()
    expect(regions()[1]?.box).toEqual(regions()[0]?.box)
    t.engine.transact('Text', (b) => b.set(v.model as Elem, 'name', 'Intro'))
    expect(regions().map((r) => r.target.kind)).toEqual(['custom', 'field'])
    t.engine.transact('Text', (b) => b.set(v.model as Elem, 'body', 'More'))
    expect(regions().map((r) => r.target.kind)).toEqual(['custom', 'field'])
    t.engine.transact('Text', (b) => b.set(v.model as Elem, 'name', ''))
    expect(regions().map((r) => r.target.kind)).toEqual(['field'])
  })

  it('keeps title, paragraph and corners in the file', () => {
    const t = setup()
    const v = t.block(t.diagram, 0, 0)
    t.engine.transact('Text', (b) => {
      b.set(v.model as Elem, 'body', 'Notes')
      b.set(v.model as Elem, 'square', true)
    })
    const back = readMdj(writeMdj(t.project))
    const block = Array.from(walk(back.project)).find((e) => e._type === 'SimpleSpaceBlock') as Elem
    expect([block['name'], block['body'], block['square']]).toEqual(['', 'Notes', true])
  })
})

describe('pictures in blocks', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

  it('accepts only raster data URLs', () => {
    expect(imageOf(PNG)).toBe(PNG)
    expect(imageOf('')).toBeNull()
    expect(imageOf('https://example.com/a.png')).toBeNull()
    expect(imageOf('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBeNull()
    expect(imageOf('data:image/png;base64,AAAA" onload="x')).toBeNull()
  })

  it('draws the picture above the text and keeps the text inside the block', () => {
    const t = setup()
    const v = t.block(t.diagram, 0, 0) as NodeView
    t.engine.transact('Picture', (b) => b.set(v.model as Elem, 'image', PNG))
    const node = computeDiagramLayout(t.diagram, t.repository, new FixedWidthTextMeasurer()).nodes.get(v._id)!
    const data = node.data as BlockData
    expect(data.image?.href).toBe(PNG)
    const image = data.image!.box
    expect(image.top).toBeGreaterThanOrEqual(node.box.top)
    for (const line of data.lines) {
      expect(line.box.top).toBeGreaterThanOrEqual(image.top + image.height)
      expect(line.box.top + line.box.height).toBeLessThanOrEqual(node.box.top + node.box.height)
    }
  })

  it('a paragraph cut for room is still all in its editing field (typing never replaces what is not drawn)', () => {
    const t = setup()
    const v = t.block(t.diagram, 0, 0) as NodeView
    const body = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')
    t.engine.transact('Picture', (b) => {
      b.set(v.model as Elem, 'image', PNG)
      b.set(v.model as Elem, 'name', 'Cat')
      b.set(v.model as Elem, 'body', body)
    })
    const node = computeDiagramLayout(t.diagram, t.repository, new FixedWidthTextMeasurer()).nodes.get(v._id)!
    const field = node.regions.find((r) => r.target.kind === 'field')
    expect(field?.text).toBe(body)
  })

  it('the text size is read in the block\'s units: a block made zoomed out with the default size is automatic', () => {
    const t = setup()
    const v = t.block(t.diagram, 0, 0) as NodeView
    t.engine.transact('Zoomed out', (b) => b.setAll(v, { scale: 2, font: { ...(v.font as Font), size: 26 }, width: 320, height: 180 }))
    expect(isAutoTextSize(v)).toBe(true)
    expect(blockTextSize(v)).toBe(13)
    t.engine.transact('Name', (b) => b.set(v.model as Elem, 'name', 'Hi'))
    // Automatic: the short title grows past the default size to fill the block.
    expect(drawnTextSize(v, new FixedWidthTextMeasurer())).toBeGreaterThan(13)
    // A size set in the block's units is stored at the block's scale, and is not automatic.
    t.engine.transact('Size', (b) => b.set(v, 'font', { ...(v.font as Font), size: storedTextSize(v, 20) }))
    expect((v.font as Font).size).toBe(40)
    expect(isAutoTextSize(v)).toBe(false)
    expect(blockTextSize(v)).toBe(20)
    expect(drawnTextSize(v, new FixedWidthTextMeasurer())).toBeLessThanOrEqual(20)
  })

  it('a block made at a zoom whose default size was rounded still has the automatic size', () => {
    const t = setup()
    const v = t.block(t.diagram, 0, 0) as NodeView
    t.engine.transact('Zoomed', (b) => b.setAll(v, { scale: 2.44, font: { ...(v.font as Font), size: 32 } }))
    expect(isAutoTextSize(v)).toBe(true)
    t.engine.transact('Zoomed', (b) => b.set(v, 'font', { ...(v.font as Font), size: 34 }))
    expect(isAutoTextSize(v)).toBe(false)
  })

  it('ignores a value that is not a picture and keeps a valid one in the file', () => {
    const t = setup()
    const v = t.block(t.diagram, 0, 0) as NodeView
    t.engine.transact('Picture', (b) => b.set(v.model as Elem, 'image', 'javascript:alert(1)'))
    const layout = () => computeDiagramLayout(t.diagram, t.repository, new FixedWidthTextMeasurer()).nodes.get(v._id)!.data as BlockData
    expect(layout().image).toBeUndefined()
    t.engine.transact('Picture', (b) => b.set(v.model as Elem, 'image', PNG))
    const back = readMdj(writeMdj(t.project))
    expect((Array.from(walk(back.project)).find((e) => e._type === 'SimpleSpaceBlock') as Elem)['image']).toBe(PNG)
  })
})

describe('moving the end of a line', () => {
  const lay = (t: ReturnType<typeof setup>) => computeDiagramLayout(t.diagram, t.repository, new FixedWidthTextMeasurer())
  const env = (t: ReturnType<typeof setup>) => ({ engine: t.engine, diagram: t.diagram, measurer: new FixedWidthTextMeasurer() })

  it('pins an end to the nearest point of the border', () => {
    const box = { left: 100, top: 100, width: 200, height: 100 }
    expect(borderAnchor(box, { x: 200, y: 90 })).toEqual({ x: 0.5, y: 0 })
    expect(borderAnchor(box, { x: 310, y: 150 })).toEqual({ x: 1, y: 0.5 })
    expect(borderAnchor(box, { x: 110, y: 150 })).toEqual({ x: 0, y: 0.5 })
    expect(borderAnchor(box, { x: 200, y: 190 })).toEqual({ x: 0.5, y: 1 })
    expect(parseAnchor('0.5,0')).toEqual({ x: 0.5, y: 0 })
    expect(parseAnchor('')).toBeNull()
    expect(parseAnchor('2,0')).toBeNull()
  })

  it('moves an end along the same block, and it follows the block', () => {
    const t = setup()
    const a = t.block(t.diagram, 0, 0) as NodeView
    const b = t.block(t.diagram, 400, 0) as NodeView
    const line = createEdge(t.engine, { kind: 'SimpleSpaceArrow', diagram: t.diagram, tail: a, head: b }).view as View
    expect(reconnectEnd(env(t), line._id, 'tail', a._id, { x: 80, y: 0 })).toBe(true)
    expect(line['tailAnchor']).toBe('0.5,0')
    let points = lay(t).edges.get(line._id)!.points
    expect(points[0]).toEqual({ x: 80, y: 0 })
    // The same point again changes nothing.
    expect(reconnectEnd(env(t), line._id, 'tail', a._id, { x: 80, y: 3 })).toBe(false)
    t.engine.transact('Move', (x) => x.set(a, 'left', 50))
    points = lay(t).edges.get(line._id)!.points
    expect(points[0]).toEqual({ x: 130, y: 0 })
    t.engine.undo()
    t.engine.undo()
    expect(line['tailAnchor']).toBe('')
  })

  it('moves an end to another block of the same level', () => {
    const t = setup()
    const a = t.block(t.diagram, 0, 0)
    const b = t.block(t.diagram, 400, 0)
    const c = t.block(t.diagram, 400, 300) as NodeView
    const line = createEdge(t.engine, { kind: 'SimpleSpaceArrow', diagram: t.diagram, tail: a, head: b }).view as View
    expect(reconnectEnd(env(t), line._id, 'head', c._id, { x: 480, y: 290 })).toBe(true)
    expect((line as EdgeViewLike).head).toBe(c)
    expect(line.model?.['target']).toBe(c.model)
    expect(line['headAnchor']).toBe('0.5,0')
  })

  it('keeps the pinned ends in the file', () => {
    const t = setup()
    const a = t.block(t.diagram, 0, 0) as NodeView
    const b = t.block(t.diagram, 400, 0)
    const line = createEdge(t.engine, { kind: 'SimpleSpaceConnection', diagram: t.diagram, tail: a, head: b }).view as View
    reconnectEnd(env(t), line._id, 'tail', a._id, { x: 160, y: 40 })
    const back = readMdj(writeMdj(t.project))
    const view = Array.from(walk(back.project)).find((e) => e._type === 'SimpleSpaceConnectionView') as Elem
    expect(view['tailAnchor']).toBe('1,0.444')
  })
})

describe('nesting and navigation', () => {
  it('enters a block through its inner diagram and leaves it again', () => {
    const { diagram, block } = setup()
    const a = block(diagram, 0, 0)
    const inner = openTargetOf(a) as Diagram
    expect(inner).toBe(innerDiagramOf(a.model))
    expect(parentDiagramOf(inner)).toBe(diagram)
    expect(parentDiagramOf(diagram)).toBeNull()
  })

  it('nests to several levels and lists them for the breadcrumb', () => {
    const { diagram, block } = setup()
    const a = block(diagram, 0, 0)
    const innerA = innerDiagramOf(a.model) as Diagram
    const b = block(innerA, 0, 0)
    const innerB = innerDiagramOf(b.model) as Diagram
    const c = block(innerB, 0, 0)
    const innerC = innerDiagramOf(c.model) as Diagram
    expect(crumbsOf(innerC).map((x) => x.diagram)).toEqual([diagram, innerA, innerB, innerC])
    expect(crumbsOf(innerC).map((x) => x.title).slice(1)).toEqual(['Block', 'Block', 'Block'])
    expect(parentDiagramOf(innerC)).toBe(innerB)
  })

  it('moving a block keeps what is inside it', () => {
    const { engine, diagram, block, repository } = setup()
    const a = block(diagram, 0, 0) as NodeView
    const innerA = innerDiagramOf(a.model) as Diagram
    block(innerA, 10, 10)
    engine.transact('Move', (b) => {
      b.set(a, 'left', 500)
      b.set(a, 'top', 400)
    })
    expect(innerDiagramOf(a.model)).toBe(innerA)
    expect(innerA.ownedViews).toHaveLength(1)
    const layout = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer())
    expect(layout.nodes.get(a._id)?.box.left).toBe(500)
  })

  it('shows how many blocks are inside', () => {
    const { diagram, block, repository } = setup()
    const a = block(diagram, 0, 0)
    block(innerDiagramOf(a.model) as Diagram, 0, 0)
    block(innerDiagramOf(a.model) as Diagram, 200, 0)
    const layout = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer())
    expect((layout.nodes.get(a._id)?.data as BlockData).inside).toBe(2)
  })
})

describe('.mdj round trip', () => {
  it('writes and re-reads nested blocks, connections and styles', () => {
    const { engine, project, diagram, block } = setup()
    const a = block(diagram, 0, 0)
    const b = block(diagram, 300, 0)
    createEdge(engine, { kind: 'SimpleSpaceArrow', diagram, tail: a, head: b })
    const innerA = innerDiagramOf(a.model) as Diagram
    block(innerA, 20, 20)
    engine.transact('Style', (t) => {
      t.set(a, 'fillColor', '#ffcc00')
      t.set(a, 'font', { ...(a.font as object), size: 20 })
    })
    const text = writeMdj(project)
    const back = readMdj(text)
    expect(back.warnings).toEqual([])
    expect(writeMdj(back.project)).toBe(text)
    expect(validateModel(back.project)).toEqual([])
    const types = new Set(Array.from(walk(back.project)).map((e) => e._type))
    for (const t of ['SimpleSpaceSpace', 'SimpleSpaceBlock', 'SimpleSpaceConnection', 'SimpleSpaceDiagram', 'SimpleSpaceBlockView', 'SimpleSpaceConnectionView']) expect(types).toContain(t)
    const top = Array.from(walk(back.project)).find((e) => e._type === 'SimpleSpaceDiagram' && isSimpleSpaceDiagram(e) && simpleSpaceOf(e)?._type === 'SimpleSpaceSpace') as Diagram
    expect(top.ownedViews.filter((v) => isKindOf(v, 'NodeView'))).toHaveLength(2)
    const reBlock = (top.ownedViews[0] as NodeView).model as Elem
    expect(innerDiagramOf(reBlock)?.ownedViews).toHaveLength(1)
  })

  it('undoes a block together with its inner diagram', () => {
    const { engine, diagram, block } = setup()
    const a = block(diagram, 0, 0)
    engine.undo()
    expect(diagram.ownedViews).toEqual([])
    expect(simpleSpaceOf(diagram)?.['blocks']).toEqual([])
    expect(simpleSpaceOf(diagram)?.['blocks']).not.toContain(a.model)
  })
})

describe('an infinite canvas', () => {
  it('registers a hook that makes the canvas free and its zoom range wide', async () => {
    const { hooksFor } = await import('../editor/actions')
    const { diagram } = setup()
    const hooks = hooksFor(diagram)
    expect(hooks?.infinite).toBe(true)
    expect(hooks?.zoomLimits?.min).toBeLessThanOrEqual(0.001)
    expect(hooks?.zoomLimits?.max).toBeGreaterThanOrEqual(8)
  })

  it('keeps blocks at negative coordinates through save and open', () => {
    const { repository, engine, project, diagram } = setup()
    const a = createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left: -300, top: -120 }).view as NodeView
    expect([a.left, a.top]).toEqual([-300, -120])
    const reopened = readMdj(writeMdj(project))
    const view = [...walk(reopened.project)].find((e) => isKindOf(e, 'NodeView')) as NodeView
    expect([view.left, view.top]).toEqual([-300, -120])
    expect(repository.get(a._id)).toBeDefined()
  })

  it('makes a block at 50% zoom twice as large in the canvas, with a text twice as large, so it looks the same size', async () => {
    const { setCreationScale, createNodeAt } = await import('../editor/actions')
    const { engine, diagram, repository } = setup()
    const env = { engine, diagram, measurer: new FixedWidthTextMeasurer() }
    const layout = computeDiagramLayout(diagram, repository, env.measurer)
    setCreationScale(1 / 0.5)
    let id: string | null
    try {
      id = createNodeAt(env, layout, 'SimpleSpaceBlock' as never, { left: 40, top: 40, width: 0, height: 0 })
    } finally {
      setCreationScale(1)
    }
    const view = repository.get(id as string) as NodeView
    expect([view.width, view.height]).toEqual([320, 180])
    expect(view['scale']).toBe(2)
    expect((view['font'] as { size: number }).size).toBe(26)
    // At 100% (scale 1) nothing changes.
    const id2 = createNodeAt(env, layout, 'SimpleSpaceBlock' as never, { left: 40, top: 40, width: 0, height: 0 })
    const plain = repository.get(id2 as string) as NodeView
    expect([plain.width, plain.height, plain['scale']]).toEqual([160, 90, 1])
  })

  it('draws a scaled block with scaled paddings and strokes, and its line at the same scale', () => {
    const { repository, engine, diagram } = setup()
    const v = createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left: 0, top: 0, width: 320, height: 180 }).view as NodeView
    engine.transact('scale', (b) => b.set(v, 'scale', 2))
    const layout = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer())
    const node = layout.nodes.get(v._id)
    expect((node?.data as BlockData).scale).toBe(2)
  })
})

describe('editing text in place', () => {
  it('covers the text drawn under the editor with the block color', () => {
    const { repository, engine, diagram, block } = setup()
    const v = block(diagram, 0, 0)
    engine.transact('color', (b) => b.set(v, 'fillColor', '#ffeeaa'))
    const layout = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer())
    const regions = layout.nodes.get(v._id)?.regions ?? []
    expect(regions.length).toBeGreaterThan(0)
    for (const r of regions) expect(r.inPlace?.background).toBe('#ffeeaa')
  })
})

describe('export', () => {
  it('exports blocks at negative coordinates, whole and with their own scale', async () => {
    const { renderDiagramSvg } = await import('../../export/svg')
    const { repository, engine, diagram, block } = setup()
    const a = block(diagram, -400, -250)
    const b = block(diagram, 300, 100)
    engine.transact('scale', (t) => t.set(b, 'scale', 2))
    createEdge(engine, { kind: 'SimpleSpaceArrow', diagram, tail: a, head: b })
    const out = renderDiagramSvg(diagram, repository, new FixedWidthTextMeasurer())
    // From the first block's corner to the second block's far corner, plus the margin.
    expect(out.bounds.left).toBeLessThanOrEqual(-400)
    expect(out.bounds.top).toBeLessThanOrEqual(-250)
    expect(out.bounds.width).toBeGreaterThan(700)
    expect(out.bounds.height).toBeGreaterThan(350)
    expect(out.svg).toContain('<path')
    expect(out.svg).toContain('stroke-width="3"')
  })
})

describe('title and paragraph', () => {
  it('Enter on the title moves on to the paragraph, which exists even when empty', () => {
    const { engine, diagram, repository } = setup()
    const v = createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left: 0, top: 0 }).view as NodeView
    engine.transact('title', (b) => b.set((repository.get(v.model!._id) as Elem), 'name', 'Intro'))
    const layout = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer())
    const regions = layout.nodes.get(v._id)?.regions ?? []
    expect(regions.map((r) => r.target.kind)).toEqual(['custom', 'field'])
    expect(regions[0]?.enterNext).toBe(true)
    expect(regions[1]?.text).toBe('')
    // The empty paragraph sits under the title, inside the block.
    const block = layout.nodes.get(v._id)?.box
    expect(regions[1]!.box.top).toBeGreaterThan(regions[0]!.box.top)
    expect(regions[1]!.box.top + regions[1]!.box.height).toBeLessThanOrEqual(block!.top + block!.height)
  })

  it('a block with no title and no paragraph: Enter on the title goes to the paragraph in the same place', () => {
    const { engine, diagram, repository } = setup()
    const v = createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left: 0, top: 0 }).view as NodeView
    const layout = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer())
    const regions = layout.nodes.get(v._id)?.regions ?? []
    expect(regions.map((r) => r.target.kind)).toEqual(['custom', 'field'])
    expect(regions[0]?.enterNext).toBe(true)
    expect(regions[1]?.text).toBe('')
  })
})

describe('text fills its block', () => {
  const sized = (w: number, h: number, name: string, body = '') => {
    const t = setup()
    const v = createNode(t.engine, { kind: 'SimpleSpaceBlock', diagram: t.diagram, left: 0, top: 0, width: w, height: h }).view as NodeView
    t.engine.transact('Text', (b) => {
      b.set(v.model as Elem, 'name', name)
      b.set(v.model as Elem, 'body', body)
    })
    const node = computeDiagramLayout(t.diagram, t.repository, new FixedWidthTextMeasurer()).nodes.get(v._id)
    return { t, v, node, lines: (node?.data as BlockData).lines }
  }

  it('a short text in a big block grows to the automatic size (4 times the default)', () => {
    const { lines } = sized(860, 300, 'Hola')
    expect(lines.length).toBe(1)
    expect(lines[0]?.font.size).toBe(52)
  })

  it('a title and a long word fill the block height, with a small margin, and keep their proportion', () => {
    const word = 'a'.repeat(400)
    const { node, lines } = sized(860, 300, 'Fisio', word)
    const box = node?.box
    expect(box).toBeDefined()
    const top = Math.min(...lines.map((l) => l.box.top))
    const bottom = Math.max(...lines.map((l) => l.box.top + l.box.height))
    const left = Math.min(...lines.map((l) => l.box.left))
    const right = Math.max(...lines.map((l) => l.box.left + l.box.width))
    // Margin: small (3% of the shorter side), and the text fills most of the height.
    expect(top - (box?.top ?? 0)).toBeLessThan(25)
    expect((box?.top ?? 0) + (box?.height ?? 0) - bottom).toBeLessThan(25)
    expect(bottom - top).toBeGreaterThan((box?.height ?? 0) * 0.8)
    expect(left).toBeGreaterThanOrEqual(box?.left ?? 0)
    expect(right).toBeLessThanOrEqual((box?.left ?? 0) + (box?.width ?? 0))
    // The title and the paragraph take the same size (the same proportion as their base sizes).
    const title = lines.find((l) => l.text === 'Fisio')
    const body = lines.find((l) => l.text !== 'Fisio')
    expect(title?.font.size).toBe(body?.font.size)
  })

  it('a text size set by hand is the most the text grows to', () => {
    const t = setup()
    const v = createNode(t.engine, { kind: 'SimpleSpaceBlock', diagram: t.diagram, left: 0, top: 0, width: 860, height: 300 }).view as NodeView
    t.engine.transact('Text', (b) => {
      b.set(v.model as Elem, 'name', 'Hola')
      b.set(v, 'font', { face: DEFAULT_FONT.face, size: 20, style: 0 })
    })
    const lines = (computeDiagramLayout(t.diagram, t.repository, new FixedWidthTextMeasurer()).nodes.get(v._id)?.data as BlockData).lines
    expect(lines[0]?.font.size).toBe(20)
  })

  it('a text size set by hand shrinks to fit a small block', () => {
    const t = setup()
    const v = createNode(t.engine, { kind: 'SimpleSpaceBlock', diagram: t.diagram, left: 0, top: 0, width: 120, height: 60 }).view as NodeView
    t.engine.transact('Text', (b) => {
      b.set(v.model as Elem, 'name', 'Hola mundo')
      b.set(v, 'font', { face: DEFAULT_FONT.face, size: 40, style: 0 })
    })
    const lines = (computeDiagramLayout(t.diagram, t.repository, new FixedWidthTextMeasurer()).nodes.get(v._id)?.data as BlockData).lines
    expect(lines[0]?.font.size).toBeLessThan(40)
    expect(lines[0]?.font.size).toBeGreaterThanOrEqual(40 * 0.4)
  })
})

describe('pictures on the canvas', () => {
  const PNG = 'data:image/webp;base64,UklGRg=='

  it('adds a bare picture block of the same size on screen at any zoom, one undo step, kept in the file', async () => {
    const { addPictureAt, PICTURE_SCREEN_WIDTH } = await import('./picture')
    const { setCreationScale } = await import('../editor/actions')
    const { engine, diagram, repository, project } = setup()
    const measurer = new FixedWidthTextMeasurer()
    const env = { engine, diagram, measurer }
    const natural = { width: 400, height: 200 }

    setCreationScale(1)
    const id100 = addPictureAt(env, computeDiagramLayout(diagram, repository, measurer), PNG, { x: 500, y: 400 }, natural)
    const v100 = repository.get(id100 as string) as NodeView
    expect([v100.width, v100.height]).toEqual([PICTURE_SCREEN_WIDTH, 120])
    expect(v100.model?.['bare']).toBe(true)
    expect(v100.model?.['image']).toBe(PNG)

    // At 50% zoom (creation scale 2) the same picture is twice as large in the canvas, the same on screen.
    setCreationScale(2)
    const id50 = addPictureAt(env, computeDiagramLayout(diagram, repository, measurer), PNG, { x: 900, y: 400 }, natural)
    setCreationScale(1)
    const v50 = repository.get(id50 as string) as NodeView
    expect(v50.width * 0.5).toBe(PICTURE_SCREEN_WIDTH)

    // Undo removes the picture in one step.
    const before = repository.get(id50 as string)
    expect(before).toBeDefined()
    engine.undo()
    expect(repository.get(id50 as string)).toBeUndefined()

    // A bare picture is drawn as the picture only: no text, no region to edit.
    const layout = computeDiagramLayout(diagram, repository, measurer)
    expect((layout.nodes.get(id100 as string)?.data as BlockData).bare).toBe(true)
    expect(layout.nodes.get(id100 as string)?.regions).toEqual([])

    // It is saved in the file with the picture inside it, and comes back as a picture.
    const back = readMdj(writeMdj(project)).project
    const pic = [...walk(back)].find((e) => isKindOf(e, 'SimpleSpaceBlock') && e['bare'] === true) as Elem | undefined
    expect(pic?.['image']).toBe(PNG)
  })

  it('refuses something that is not a picture', async () => {
    const { addPictureAt } = await import('./picture')
    const { engine, diagram, repository } = setup()
    const measurer = new FixedWidthTextMeasurer()
    expect(addPictureAt({ engine, diagram, measurer }, computeDiagramLayout(diagram, repository, measurer), 'https://example.com/a.png', { x: 0, y: 0 }, { width: 1, height: 1 })).toBeNull()
  })
})
