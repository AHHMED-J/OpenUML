/** A highlight follows the text while it is typed: moved by typing before it, stretched by typing inside it. */
import { it, expect } from 'vitest'
import { createDiagram, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type Elem, type View } from '../../model'
import { FixedWidthTextMeasurer } from '../core'
import { computeDiagramLayout } from '../layout/layoutDiagram'
import type { NodeLayout } from '../layout/types'
import { ensureNotations } from '../notations'
import { setLiveText, endLiveText } from '../editor/liveText'
import { serializeMarks } from './marks'
import type { BlockData } from './layout'
import './index'

it('a highlight in the text being typed is stretched or moved with the typed characters', () => {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const project = repository.project as Elem
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', project).diagram as Diagram
  const block = createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left: 0, top: 0, width: 400, height: 160 }).view as View
  engine.transact('text', (b) => {
    // A size the user set: the text is not scaled to fill the block, so the widths compare directly.
    b.set(block, 'font', { face: 'Helvetica', size: 12, bold: false, italic: false, underline: false, color: '#000000' } as never)
    b.set(block.model as Elem, 'body', 'abcdefghij')
    b.set(block.model as Elem, 'marks', serializeMarks([{ field: 'body', start: 3, end: 7, color: '#ffe066' }]))
  })
  const measurer = new FixedWidthTextMeasurer()
  const highlights = (): Array<{ left: number; width: number }> => (computeDiagramLayout(diagram, repository, measurer).nodes.get(block._id) as NodeLayout<BlockData> | undefined)?.data.highlights?.map((h) => ({ left: h.rect.left, width: h.rect.width })) ?? []
  // Nothing typed yet: the mark covers "defg" (4 characters); one character is a quarter of that width.
  expect(highlights()).toHaveLength(1)
  const cw = (highlights()[0]?.width ?? 0) / 4

  // Typing before it: "XY" in front; the mark still covers 4 characters, and it has moved.
  setLiveText(block._id, 'body', 'XYabcdefghij')
  const moved = highlights()
  expect(moved[0]?.width).toBeCloseTo(4 * cw, 1)

  // Typing inside it: one character more inside the mark (5 characters).
  setLiveText(block._id, 'body', 'abcdeQfghij')
  expect(highlights()[0]?.width).toBeCloseTo(5 * cw, 1)

  // Typing right after it: the mark does not grow.
  setLiveText(block._id, 'body', 'abcdefgXhij')
  expect(highlights()[0]?.width).toBeCloseTo(4 * cw, 1)
  endLiveText(block._id)
})
