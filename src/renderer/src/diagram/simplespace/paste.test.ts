/**
 * A pasted (or duplicated) block is a block of its own: it has its own inside, which can be entered and
 * edited without changing the original or other copies. Its nested blocks, lines, T branches, note and
 * picture are copied with new IDs; lines between copied blocks join the copies.
 */
import { describe, expect, it } from 'vitest'
import { createDiagram, createEdge, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, isKindOf, listField, Repository, type Diagram, type EdgeView, type Elem, type View } from '../../model'
import { innerDiagramOf, simpleSpaceOf } from '../../model/factories-simplespace'
import { readMdj, writeMdj } from '../../format/mdj'
import { packSimpleSpace, unpackSimpleSpace } from '../../format/simpleSpaceFile'
import { copyViews, duplicateViews, parseClipboard, pasteViews, serializeClipboard } from '../clipboard'
import { ensureNotations } from '../notations'
import { diagramCanHostView } from '../../ui/toolbox/palettes'
import { openTargetOf } from './navigation'
import { hangsOn } from './connections'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9Qz3AAAAEgAJcHr1lRAAAAAElFTkSuQmCC'

function setup() {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const root = repository.project as Elem
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', root).diagram as Diagram
  const block = (d: Diagram, left: number, top: number, kind: 'SimpleSpaceBlock' | 'SimpleSpaceNote' = 'SimpleSpaceBlock'): View =>
    createNode(engine, { kind, diagram: d, left, top, width: 160, height: 90 }).view as View
  const line = (d: Diagram, tail: View, head: View): EdgeView => createEdge(engine, { kind: 'SimpleSpaceConnection', diagram: d, tail, head }).view as EdgeView
  const name = (el: Elem | null | undefined, text: string) => engine.transact('name', (b) => b.set(el as Elem, 'name', text))
  /** Copies `views` and pastes them into `into` (default: the same diagram); returns the new top-level views. */
  const paste = (views: readonly View[], into: Diagram = diagram): View[] => {
    const payload = parseClipboard(serializeClipboard(copyViews(repository, views[0]?._parent as Diagram, views.map((v) => v._id)) ?? (null as never)))
    if (!payload) throw new Error('no payload')
    return pasteViews(engine, into, payload, undefined, diagramCanHostView).map((id) => repository.get(id) as View)
  }
  return { repository, engine, root, diagram, block, line, name, paste }
}

/** Every element in the subtree of `el` (itself included). */
function subtree(el: Elem): Elem[] {
  const out: Elem[] = []
  const visit = (e: Elem) => {
    out.push(e)
    for (const field of ['ownedElements', 'blocks', 'connections', 'ownedViews', 'subViews']) for (const c of listField(e, field)) visit(c as Elem)
  }
  visit(el)
  return out
}

const inside = (view: View): Diagram => {
  const d = openTargetOf(view)
  if (!d) throw new Error('the block cannot be entered')
  return d as Diagram
}
const blocksIn = (d: Diagram): Elem[] => listField(simpleSpaceOf(d) as Elem, 'blocks') as Elem[]
const namesIn = (d: Diagram): string[] => blocksIn(d).map((b) => b['name'] as string)

/** A block "A" with a nested block "Inner", which holds "Deep" (three levels). */
function nested(t: ReturnType<typeof setup>) {
  const a = t.block(t.diagram, 0, 0)
  t.name(a.model, 'A')
  const inner = t.block(inside(a), 10, 10)
  t.name(inner.model, 'Inner')
  const deep = t.block(inside(inner), 10, 10)
  t.name(deep.model, 'Deep')
  return { a, inner, deep }
}

describe('pasting a Simple Space block', () => {
  it('pasted twice, each copy can be entered and editing inside one does not change the others', () => {
    const t = setup()
    const { a } = nested(t)
    const [c1] = t.paste([a])
    const [c2] = t.paste([a])
    const views = [a, c1, c2] as View[]
    const insides = views.map(inside)
    expect(new Set(insides).size).toBe(3)
    // Each inside is the space of its own block, and shows its own copy of "Inner".
    insides.forEach((d, i) => expect(simpleSpaceOf(d)).toBe(views[i]?.model))
    insides.forEach((d) => expect(namesIn(d)).toEqual(['Inner']))
    const innerViews = insides.map((d) => listField(d, 'ownedViews')[0] as View)
    expect(new Set(innerViews.map((v) => v.model)).size).toBe(3)
    innerViews.forEach((v, i) => expect(v.model?._parent).toBe(views[i]?.model))

    // Edit inside copy 1: rename and add a block. The original and copy 2 do not change.
    t.name(blocksIn(insides[1] as Diagram)[0], 'Changed')
    t.block(insides[1] as Diagram, 300, 10)
    expect(namesIn(insides[0] as Diagram)).toEqual(['Inner'])
    expect(namesIn(insides[2] as Diagram)).toEqual(['Inner'])
    expect(namesIn(insides[1] as Diagram)).toEqual(['Changed', ''])
    // And the other way: editing the original does not change the copies.
    t.name(blocksIn(insides[0] as Diagram)[0], 'Original')
    expect(namesIn(insides[2] as Diagram)).toEqual(['Inner'])
    t.name(a.model, 'A2')
    expect(c1?.model?.['name']).toBe('A')
  })

  it('copies the inside to any depth, sharing no ID with the original or the other copy', () => {
    const t = setup()
    const { a } = nested(t)
    const [c1] = t.paste([a])
    const [c2] = t.paste([a])
    const ids = [a, c1, c2].map((v) => new Set([v as View, ...subtree((v as View).model as Elem)].map((e) => e._id)))
    expect(ids[1]?.size).toBe(ids[0]?.size)
    for (const [x, y] of [
      [0, 1],
      [0, 2],
      [1, 2]
    ] as const) {
      expect([...(ids[x] as Set<string>)].filter((id) => ids[y]?.has(id))).toEqual([])
    }
    // Three levels, each can be entered.
    const deepOfCopy = blocksIn(inside(listField(inside(c2 as View), 'ownedViews')[0] as View))
    expect(deepOfCopy.map((b) => b['name'])).toEqual(['Deep'])
    expect(innerDiagramOf(deepOfCopy[0])).not.toBeNull()
    // Every view inside a copy shows an element inside that copy.
    const own = new Set(subtree(c2?.model as Elem))
    for (const e of own) if (isKindOf(e, 'View') && (e as View).model) expect(own.has((e as View).model as Elem)).toBe(true)
  })

  it('copies the lines inside, with a T branch hanging on the copied line', () => {
    const t = setup()
    const a = t.block(t.diagram, 0, 0)
    const d = inside(a)
    const x = t.block(d, 0, 0)
    const y = t.block(d, 400, 0)
    const z = t.block(d, 200, 200)
    const trunk = t.line(d, x, y)
    const branch = t.line(d, x, z)
    t.engine.transact('hang', (b) => b.set(branch, 'tailAnchor', `on:${trunk._id}`))
    const [copy] = t.paste([a])
    const cd = inside(copy as View)
    const lines = listField(cd, 'ownedViews').filter((v) => isKindOf(v, 'EdgeView')) as EdgeView[]
    expect(lines).toHaveLength(2)
    const copiedBranch = lines.find((l) => hangsOn(l) !== null) as EdgeView
    const copiedTrunk = lines.find((l) => l !== copiedBranch) as EdgeView
    expect(hangsOn(copiedBranch)).toBe(copiedTrunk._id)
    expect(listField(simpleSpaceOf(cd) as Elem, 'connections')).toHaveLength(2)
    for (const l of lines) {
      expect(cd).toBe(l._parent)
      expect((l.tail as View)._parent).toBe(cd)
      expect((l.head as View)._parent).toBe(cd)
    }
  })

  it('pastes several blocks with the lines between them joining the copies, and a branch on the copied line', () => {
    const t = setup()
    const a = t.block(t.diagram, 0, 0)
    const b = t.block(t.diagram, 400, 0)
    const c = t.block(t.diagram, 200, 200)
    const trunk = t.line(t.diagram, a, b)
    const branch = t.line(t.diagram, a, c)
    t.engine.transact('hang', (bl) => bl.set(branch, 'tailAnchor', `on:${trunk._id}`))
    const pasted = t.paste([a, b, c, trunk, branch])
    const blocks = pasted.filter((v) => !isKindOf(v, 'EdgeView'))
    const lines = pasted.filter((v) => isKindOf(v, 'EdgeView')) as EdgeView[]
    expect(blocks).toHaveLength(3)
    expect(lines).toHaveLength(2)
    for (const l of lines) {
      expect(blocks.includes(l.head as View)).toBe(true)
      expect(blocks.includes(l.tail as View) || lines.includes(l.tail as EdgeView)).toBe(true)
    }
    const copiedBranch = lines.find((l) => hangsOn(l) !== null) as EdgeView
    expect(lines.map((l) => l._id)).toContain(hangsOn(copiedBranch))
    blocks.forEach((v) => expect(inside(v)).not.toBe(inside(a)))
  })

  it('copies a note and a block with a picture, and each can be entered', () => {
    const t = setup()
    const note = t.block(t.diagram, 0, 0, 'SimpleSpaceNote')
    const pic = t.block(t.diagram, 300, 0)
    t.engine.transact('pictures', (b) => {
      b.set(note.model as Elem, 'image', PNG)
      b.set(note.model as Elem, 'body', 'nota')
      b.set(pic.model as Elem, 'image', PNG)
    })
    const [n2, p2] = t.paste([note, pic])
    expect(n2?.model?.['note']).toBe(true)
    expect(n2?.model?.['image']).toBe(PNG)
    expect(p2?.model?.['image']).toBe(PNG)
    expect(inside(n2 as View)).not.toBe(inside(note))
    expect(inside(p2 as View)).not.toBe(inside(pic))
  })

  it('pastes into another space: the copy belongs to that space and keeps its own inside', () => {
    const t = setup()
    const { a } = nested(t)
    const other = t.block(t.diagram, 600, 0)
    const target = inside(other)
    const [copy] = t.paste([a], target)
    expect(copy?.model?._parent).toBe(other.model)
    expect(namesIn(inside(copy as View))).toEqual(['Inner'])
    expect(inside(copy as View)).not.toBe(inside(a))
  })

  it('undo removes the copy with its inside, redo brings it back', () => {
    const t = setup()
    const { a } = nested(t)
    const before = [...t.repository.elements()].length
    const [copy] = t.paste([a])
    const added = [...t.repository.elements()].length - before
    expect(added).toBe(subtree(copy?.model as Elem).length + 1)
    t.engine.undo()
    expect([...t.repository.elements()].length).toBe(before)
    expect(t.repository.has(copy?._id as string)).toBe(false)
    t.engine.redo()
    expect([...t.repository.elements()].length).toBe(before + added)
    expect(namesIn(inside(t.repository.get(copy?._id as string) as View))).toEqual(['Inner'])
  })

  it('duplicate also gives the copy its own inside', () => {
    const t = setup()
    const { a } = nested(t)
    const [id] = duplicateViews(t.engine, t.diagram, [a._id])
    const copy = t.repository.get(id as string) as View
    expect(inside(copy)).not.toBe(inside(a))
    expect(namesIn(inside(copy))).toEqual(['Inner'])
  })

  it('saved as .ssp and opened again, the copy still has its own inside', async () => {
    const t = setup()
    const { a } = nested(t)
    const [copy] = t.paste([a])
    t.name(blocksIn(inside(copy as View))[0], 'Changed')
    const { repository } = readMdj(await unpackSimpleSpace(await packSimpleSpace(writeMdj(t.root))))
    const reA = repository.get(a._id) as View
    const reCopy = repository.get(copy?._id as string) as View
    expect(namesIn(inside(reA))).toEqual(['Inner'])
    expect(namesIn(inside(reCopy))).toEqual(['Changed'])
  })
})
