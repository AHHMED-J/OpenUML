/**
 * The in-place caret of every text of a block stays inside the block, whatever the text: empty title, empty paragraph,
 * a title with no paragraph, long and wrapped text, and the notes. The caret is computed from the layout's own regions and
 * drawn lines (characters measured by the fixed-width measurer, so the check is about placement, not font metrics).
 */
import { describe, expect, it } from 'vitest'
import { createDiagram, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type Elem, type NodeKind, type View } from '../../model'
import { FixedWidthTextMeasurer } from '../core'
import { inPlaceGeometry, type Box, type DrawnRow } from '../editor/inPlaceCaret'
import { computeDiagramLayout } from '../layout/layoutDiagram'
import type { NodeLayout, TextLine } from '../layout/types'
import { ensureNotations } from '../notations'
import type { BlockData } from './layout'

const measurer = new FixedWidthTextMeasurer()
const LONG = 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince'

/** The drawn rows of one field, as the page would report them, with characters measured by the measurer. */
function rowsOf(lines: readonly TextLine[], field: 'name' | 'body'): DrawnRow[] {
  return lines
    .filter((l) => l.source?.field === field)
    .map((l) => {
      const width = measurer.measure(l.text, l.font).width
      const x0 = l.box.left + (l.box.width - width) / 2
      const charW = l.text.length > 0 ? width / l.text.length : 0
      const chars = [...l.text].map((_, i) => ({ left: x0 + i * charW, top: l.box.top + (l.box.height - l.font.size) / 2, width: charW, height: l.font.size }))
      const point = { left: x0 + width / 2, top: l.box.top + l.box.height / 2 - l.font.size / 2, width: 0, height: l.font.size }
      return { start: l.source!.start, length: l.text.length, chars, point }
    })
}

function inside(c: Box, b: Box): boolean {
  const eps = 0.5
  return c.left >= b.left - eps && c.left <= b.left + b.width + eps && c.top >= b.top - eps && c.top + c.height <= b.top + b.height + eps
}

describe('the in-place caret stays inside its block', () => {
  ensureNotations()
  const cases: Array<{ kind: NodeKind; name: string; body: string }> = []
  const kinds: NodeKind[] = ['SimpleSpaceSquareBlock', 'SimpleSpaceBlock', 'SimpleSpaceNote']
  for (const kind of kinds) {
    for (const name of ['', 'Hola']) {
      for (const body of ['', 'uno', LONG]) cases.push({ kind, name, body })
    }
  }
  for (const c of cases) {
    it(`${c.kind} title "${c.name}" paragraph "${c.body.slice(0, 12)}"`, () => {
      const repository = new Repository(createDefaultProject())
      const engine = new ModelEngine(repository)
      const diagram = createDiagram(engine, 'SimpleSpaceDiagram', repository.project as Elem).diagram as Diagram
      const view = createNode(engine, { kind: c.kind, diagram, left: 0, top: 0, width: 240, height: 150 }).view as View
      engine.transact('text', (b) => {
        if (c.kind !== 'SimpleSpaceNote') b.set(view.model as Elem, 'name', c.name)
        b.set(view.model as Elem, 'body', c.body)
      })
      const layout = computeDiagramLayout(diagram, repository, measurer).nodes.get(view._id) as NodeLayout<BlockData>
      const block = layout.box
      expect(layout.regions.length).toBeGreaterThan(0)
      for (const region of layout.regions) {
        const field: 'name' | 'body' = region.target.kind === 'custom' ? 'name' : 'body'
        const text = region.text
        const rows = rowsOf(layout.data.lines, field)
        const lineHeight = region.lineHeight ?? region.font.size
        for (const offset of [0, text.length]) {
          const g = inPlaceGeometry({ rows, selectionStart: offset, selectionEnd: offset, fallback: region.box, lineHeight, origin: { left: 0, top: 0 } })
          expect(inside(g.caret, block), `${field} offset ${offset}: caret ${JSON.stringify(g.caret)} in block ${JSON.stringify(block)}`).toBe(true)
        }
      }
    })
  }
})
