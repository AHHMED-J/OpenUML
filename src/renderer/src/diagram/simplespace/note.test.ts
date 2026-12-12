/** A note: a Simple Space block that holds only text (no title), yellow by default, with a folded corner. */
import { afterEach, describe, expect, it } from 'vitest'
import { createDiagram, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type Elem, type NodeView } from '../../model'
import { SIMPLESPACE_NOTE_FILL } from '../../model/factories-simplespace'
import { FixedWidthTextMeasurer, type Rect } from '../core'
import { computeDiagramLayout } from '../layout/layoutDiagram'
import { ensureNotations } from '../notations'
import { endLiveText, freezeTextSize, setLiveText } from '../editor/liveText'
import type { BlockData } from './layout'

const measurer = new FixedWidthTextMeasurer()

function setup(kind: 'SimpleSpaceNote' | 'SimpleSpaceBlock', width: number, height: number) {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const project = repository.project as Elem
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', project).diagram as Diagram
  const view = createNode(engine, { kind, diagram, left: 0, top: 0, width, height }).view as NodeView
  const node = () => computeDiagramLayout(diagram, repository, measurer).nodes.get(view._id)
  return { view, node, model: view.model as Elem }
}

describe('a note', () => {
  let viewId = ''
  afterEach(() => {
    if (viewId) endLiveText(viewId)
    viewId = ''
  })

  it('is a block flagged as a note, yellow by default, with no title', () => {
    const t = setup('SimpleSpaceNote', 160, 90)
    expect(t.model['note']).toBe(true)
    expect(t.view['fillColor']).toBe(SIMPLESPACE_NOTE_FILL)
    expect(t.model['name']).toBe('')
    expect((t.node()?.data as BlockData).note).toBe(true)
  })

  it('has one region for its text, and no title region', () => {
    const t = setup('SimpleSpaceNote', 160, 90)
    const regions = t.node()?.regions ?? []
    expect(regions).toHaveLength(1)
    expect(regions[0]?.target).toEqual({ kind: 'field', elementId: t.model._id, field: 'body' })
  })

  it('a typed text grows the note like a block, and a typed title is ignored', () => {
    const t = setup('SimpleSpaceNote', 160, 90)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', 'should not show')
    setLiveText(viewId, 'body', 'word '.repeat(80))
    const box = t.node()?.box as Rect
    expect(box.height).toBeGreaterThan(90)
    const lines = (t.node()?.data as BlockData).lines.map((l) => l.text).join(' ')
    expect(lines).not.toContain('should not show')
  })

  it('a block (not a note) keeps its title region and no note flag', () => {
    const t = setup('SimpleSpaceBlock', 160, 90)
    expect((t.node()?.data as BlockData).note).toBeUndefined()
    expect(t.node()?.regions.some((r) => r.target.kind === 'custom')).toBe(true)
  })
})
