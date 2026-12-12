/** Each drawn line of a block says which field it shows and where that field's text starts, so an editor can place its caret. */
import { describe, expect, it } from 'vitest'
import { createDiagram, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type Elem, type View } from '../../model'
import { FixedWidthTextMeasurer } from '../core'
import { computeDiagramLayout } from '../layout/layoutDiagram'
import type { NodeLayout } from '../layout/types'
import { ensureNotations } from '../notations'
import type { BlockData } from './layout'

describe('the drawn lines of a block', () => {
  it('say which field they show and the offset of their first character', () => {
    ensureNotations()
    const repository = new Repository(createDefaultProject())
    const engine = new ModelEngine(repository)
    const diagram = createDiagram(engine, 'SimpleSpaceDiagram', repository.project as Elem).diagram as Diagram
    const block = createNode(engine, { kind: 'SimpleSpaceSquareBlock', diagram, left: 0, top: 0, width: 240, height: 150 }).view as View
    engine.transact('text', (b) => {
      b.set(block.model as Elem, 'name', 'Hola')
      b.set(block.model as Elem, 'body', 'uno dos tres')
    })
    const layout = computeDiagramLayout(diagram, repository, new FixedWidthTextMeasurer()).nodes.get(block._id) as NodeLayout<BlockData>
    const lines = layout.data.lines
    const title = lines.find((l) => l.source?.field === 'name')
    expect(title?.text).toBe('Hola')
    expect(title?.source?.start).toBe(0)
    const body = lines.filter((l) => l.source?.field === 'body')
    expect(body.length).toBeGreaterThan(0)
    // Each body line starts where its text starts in the paragraph ("uno dos tres"), wrapped lines included.
    for (const line of body) expect('uno dos tres'.indexOf(line.text, line.source!.start)).toBe(line.source!.start)
  })
})
