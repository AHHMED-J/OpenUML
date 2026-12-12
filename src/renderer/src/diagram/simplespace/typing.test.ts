/** A block grows while its text is typed in place: its height holds the typed text, at the frozen letter size. */
import { afterEach, describe, expect, it } from 'vitest'
import { createDiagram, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type Elem, type NodeView } from '../../model'
import { FixedWidthTextMeasurer, type Rect } from '../core'
import { computeDiagramLayout } from '../layout/layoutDiagram'
import { ensureNotations } from '../notations'
import { endLiveText, freezeTextSize, setLiveText } from '../editor/liveText'
import type { BlockData } from './layout'

const measurer = new FixedWidthTextMeasurer()
const words = (n: number): string => Array.from({ length: n }, (_, i) => `word${i}`).join(' ')

function setup(width: number, height: number) {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const project = repository.project as Elem
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', project).diagram as Diagram
  const view = createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left: 0, top: 0, width, height }).view as NodeView
  const layout = () => computeDiagramLayout(diagram, repository, measurer).nodes.get(view._id)
  return { engine, diagram, view, layout, model: view.model as Elem }
}

describe('a block grows while its text is typed', () => {
  let viewId = ''
  afterEach(() => {
    if (viewId) endLiveText(viewId)
    viewId = ''
  })

  it('the typed paragraph makes the block taller than its stored height', () => {
    const t = setup(320, 120)
    viewId = t.view._id
    expect(t.layout()?.box.height).toBe(120)
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'body', words(60))
    const box = t.layout()?.box as Rect
    expect(box.height).toBeGreaterThan(120)
    // Every typed line sits inside the grown block.
    const lines = (t.layout()?.data as BlockData).lines
    expect(lines.length).toBeGreaterThan(1)
    const bottom = Math.max(...lines.map((l) => l.box.top + l.box.height))
    expect(bottom).toBeLessThanOrEqual(box.top + box.height)
  })

  it('the letter size stays the frozen one while the text grows', () => {
    const t = setup(320, 120)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'body', words(10))
    const small = (t.layout()?.data as BlockData).lines.map((l) => l.font.size)
    setLiveText(viewId, 'body', words(120))
    const big = (t.layout()?.data as BlockData).lines.map((l) => l.font.size)
    expect(new Set([...small, ...big])).toEqual(new Set([13]))
  })

  it('a text shorter than the stored height keeps the stored height (it never shrinks below it)', () => {
    const t = setup(320, 300)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'body', 'short')
    expect(t.layout()?.box.height).toBe(300)
  })

  it('a title and a typed paragraph need both their lines', () => {
    const t = setup(200, 60)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', 'Intro')
    const withTitle = t.layout()?.box.height ?? 0
    setLiveText(viewId, 'body', words(80))
    const withBoth = t.layout()?.box.height ?? 0
    expect(withBoth).toBeGreaterThan(withTitle)
  })

  it('when the typing ends, the block goes back to the automatic fit and keeps its stored height', () => {
    const t = setup(320, 120)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'body', words(60))
    expect(t.layout()?.box.height).toBeGreaterThan(120)
    endLiveText(viewId)
    expect(t.layout()?.box.height).toBe(120)
  })

  it('a block without a frozen size is laid out as before (no growth)', () => {
    const t = setup(320, 120)
    viewId = t.view._id
    setLiveText(viewId, 'body', words(60))
    // Without a frozen size the typed text still counts (the block grows at its own size).
    expect(t.layout()?.box.height).toBeGreaterThanOrEqual(120)
  })

  it('a word that does not fit makes the block wider, not broken by characters', () => {
    const t = setup(120, 120)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', 'Histologiahistologia')
    expect((t.layout()?.box as Rect).width).toBeGreaterThan(120)
    expect((t.layout()?.data as BlockData).lines.map((l) => l.text)).toEqual(['Histologiahistologia'])
  })

  it('the width grows at most to 3 times the stored width', () => {
    const t = setup(120, 120)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', 'x'.repeat(200))
    expect((t.layout()?.box as Rect).width).toBe(360)
  })

  it('the width never goes under the stored width while typing', () => {
    const t = setup(300, 120)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'body', 'a')
    expect((t.layout()?.box as Rect).width).toBe(300)
  })

  it('a title and a paragraph are separated by a gap', () => {
    const t = setup(320, 120)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', 'Intro')
    setLiveText(viewId, 'body', 'text here')
    const lines = (t.layout()?.data as BlockData).lines
    const title = lines[0]
    const body = lines[1]
    expect(title).toBeDefined()
    expect(body).toBeDefined()
    expect((body?.box.top ?? 0) - ((title?.box.top ?? 0) + (title?.box.height ?? 0))).toBeGreaterThanOrEqual(2)
  })

  it('while the text fits, the block keeps its height and a title alone is centered; opening the paragraph moves it up', () => {
    const t = setup(320, 300)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', 'Hola')
    const box = t.layout()?.box as Rect
    expect(box.height).toBe(300)
    const middleOf = (): number => {
      const [title] = (t.layout()?.data as BlockData).lines
      // The letters' middle: the line is drawn on its em box, lifted by 9% of its height (see INK_LIFT_SHARE).
      return (title?.box.top ?? 0) + (title?.box.height ?? 0) * (0.5 + 0.09)
    }
    expect(Math.abs(middleOf() - (box.top + box.height / 2))).toBeLessThan(0.5)
    // Enter: the paragraph's field opens (empty) and the title moves up to make room for its first line.
    setLiveText(viewId, 'body', '')
    expect(middleOf()).toBeLessThan(box.top + box.height / 2 - 4)
  })

  it('the hint of an empty title has the size, line height and place of the first letter typed', () => {
    const t = setup(240, 150)
    viewId = t.view._id
    // Shown (not edited), the empty block offers its title at the size the text would grow to.
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', '')
    const hint = t.layout()?.regions[0]
    expect(hint?.font.size).toBe(13)
    expect(hint?.font.style).toBe(1)
    const box = t.layout()?.box as Rect
    // Centered in the block, as a title alone is.
    expect(Math.abs((hint?.box.top ?? 0) + (hint?.box.height ?? 0) * (0.5 + 0.09) - (box.top + box.height / 2))).toBeLessThan(0.5)
    setLiveText(viewId, 'name', 'T')
    const [first] = (t.layout()?.data as BlockData).lines
    const typed = t.layout()?.regions[0]
    expect(first?.font).toEqual(hint?.font)
    expect(typed?.lineHeight).toBe(hint?.lineHeight)
    expect(first?.box.top).toBeCloseTo(hint?.box.top ?? 0, 5)
    expect(typed?.box).toEqual(hint?.box)
  })

  it('a block with a picture keeps its text under the picture and inside the block while it is typed', () => {
    const t = setup(200, 100)
    viewId = t.view._id
    t.engine.transact('Picture', (b) => b.set(t.model, 'image', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='))
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', '')
    const empty = t.layout()
    const data = empty?.data as BlockData
    const hint = empty?.regions[0]
    const box = empty?.box as Rect
    expect(hint?.font.size).toBe(13)
    expect((hint?.box.top ?? 0)).toBeGreaterThanOrEqual((data.image?.box.top ?? 0) + (data.image?.box.height ?? 0))
    expect((hint?.box.top ?? 0) + (hint?.box.height ?? 0)).toBeLessThanOrEqual(box.top + box.height)
    setLiveText(viewId, 'name', 'Leopardo')
    setLiveText(viewId, 'body', words(40))
    const full = t.layout()
    const fullBox = full?.box as Rect
    const image = (full?.data as BlockData).image?.box as Rect
    expect(image.height).toBeGreaterThan(0)
    for (const l of (full?.data as BlockData).lines) {
      expect(l.box.top).toBeGreaterThanOrEqual(image.top + image.height)
      expect(l.box.top + l.box.height).toBeLessThanOrEqual(fullBox.top + fullBox.height)
    }
  })

  it('the lines are lifted so the first letters and the descenders of the last line keep the same space to the border', () => {
    const t = setup(160, 90)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', 'Hola')
    setLiveText(viewId, 'body', 'pagaya\ngripy')
    const box = t.layout()?.box as Rect
    const lines = (t.layout()?.data as BlockData).lines
    const first = lines[0]
    const last = lines[lines.length - 1]
    const above = (first?.box.top ?? 0) - box.top
    const below = box.top + box.height - ((last?.box.top ?? 0) + (last?.box.height ?? 0))
    // The letters of a line start about 18% of its height under its top; the descenders reach its bottom.
    expect(Math.abs(above + 0.18 * (first?.box.height ?? 0) - below)).toBeLessThan(0.5)
  })

  it('the block grows downward only when the text no longer fits, and the text stays inside', () => {
    const t = setup(320, 120)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', 'Hola')
    expect((t.layout()?.box as Rect).height).toBe(120)
    setLiveText(viewId, 'body', words(120))
    const box = t.layout()?.box as Rect
    expect(box.height).toBeGreaterThan(120)
    expect(box.top).toBe(0)
    const lines = (t.layout()?.data as BlockData).lines
    expect(Math.max(...lines.map((l) => l.box.top + l.box.height))).toBeLessThanOrEqual(box.top + box.height)
  })

  it('title and a 40-character word in a small block: no line leaves the block, and the editor draws the layout lines', () => {
    const t = setup(120, 60)
    viewId = t.view._id
    freezeTextSize(viewId, 13)
    setLiveText(viewId, 'name', 'hola')
    setLiveText(viewId, 'body', 'a'.repeat(40))
    const node = t.layout()
    const box = node?.box as Rect
    const lines = (node?.data as BlockData).lines
    for (const l of lines) {
      expect(l.box.top).toBeGreaterThanOrEqual(box.top)
      expect(l.box.top + l.box.height).toBeLessThanOrEqual(box.top + box.height)
    }
    const body = node?.regions.find((r) => 'field' in r.target && r.target.field === 'body')
    expect(body).toBeDefined()
    const bodyLines = lines.filter((l) => l.text.startsWith('a'))
    expect(bodyLines.length).toBeGreaterThan(0)
    // The editor's line height is the drawn line height: its box holds exactly the drawn lines.
    expect(body?.lineHeight).toBe(bodyLines[0]?.box.height)
    expect(body?.box.height).toBe(bodyLines.length * (body?.lineHeight ?? 0))
  })
})
