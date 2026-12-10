/**
 * Layout of a Simple Space block: a title (bold) and a paragraph under it, either of them optional,
 * wrapped to the block and centered. Rounded or square corners (`square`). Text is edited in place.
 */
import type { NodeView } from '../../model'
import { withFontStyle, wrapText } from '../core'
import { nodeLayout, styleOf } from '../layout/helpers'
import type { EditRegion, LayoutContext, NodeLayout, TextLine } from '../layout/types'
import { SIMPLESPACE_TITLE_SYNTAX } from './quickEdit'

export interface BlockData {
  readonly lines: readonly TextLine[]
  readonly square: boolean
  /** Blocks inside this one (shown as a small badge). */
  readonly inside: number
}

const PAD = 12
const GAP = 6
const MIN = { width: 80, height: 44 }

export function layoutBlock(view: NodeView, ctx: LayoutContext): NodeLayout<BlockData> {
  const style = styleOf(view)
  const model = view.model
  const title = typeof model?.['name'] === 'string' ? (model['name'] as string) : ''
  const body = typeof model?.['body'] === 'string' ? (model['body'] as string) : ''
  const square = model?.['square'] === true
  const inside = Array.isArray(model?.['blocks']) ? (model['blocks'] as unknown[]).length : 0
  const titleFont = withFontStyle(style.font, true, false)
  const lineHeight = Math.max(1, ctx.measurer.measure('Ag', style.font).height)
  const titleHeight = Math.max(1, ctx.measurer.measure('Ag', titleFont).height)
  const rows = (text: string, width: number, font: typeof style.font): string[] => (text === '' ? [] : wrapText(text, Math.max(10, width - PAD * 2), font, ctx.measurer))
  /** Both blocks of text with their rows, for a block `width` wide. */
  const content = (width: number): { t: string[]; b: string[]; height: number } => {
    const t = rows(title, width, titleFont)
    const b = rows(body, width, style.font)
    const height = t.length * titleHeight + b.length * lineHeight + (t.length > 0 && b.length > 0 ? GAP : 0)
    return { t, b, height }
  }
  const minHeight = Math.max(MIN.height, content(Math.max(MIN.width, Math.round(view.width ?? 0))).height + PAD * 2)
  return nodeLayout<BlockData>(view, {
    minWidth: MIN.width,
    minHeight,
    outline: 'rect',
    style,
    data: (box) => {
      const c = content(box.width)
      let y = box.top + (box.height - c.height) / 2
      const lines: TextLine[] = []
      const place = (rows: string[], font: typeof style.font, h: number): void => {
        for (const text of rows) {
          lines.push({ text, font, align: 'center', box: { left: box.left + PAD, top: y, width: Math.max(0, box.width - PAD * 2), height: h } })
          y += h
        }
      }
      place(c.t, titleFont, titleHeight)
      if (c.t.length > 0 && c.b.length > 0) y += GAP
      place(c.b, style.font, lineHeight)
      return { lines, square, inside }
    },
    regions: (box): EditRegion[] => {
      if (!model) return []
      const c = content(box.width)
      const top = box.top + (box.height - c.height) / 2
      const left = box.left + PAD
      const width = Math.max(0, box.width - PAD * 2)
      const inPlace = { color: style.fontColor }
      const regions: EditRegion[] = []
      // An empty block offers its title; a block with a paragraph only edits that paragraph.
      if (c.t.length > 0 || c.b.length === 0) {
        const h = Math.max(titleHeight, c.t.length * titleHeight)
        regions.push({ box: { left, top: c.t.length > 0 ? top : box.top + (box.height - h) / 2, width, height: h }, target: { kind: 'custom', elementId: model._id, syntax: SIMPLESPACE_TITLE_SYNTAX }, text: title, font: titleFont, inPlace })
      }
      if (c.b.length > 0) {
        const bodyTop = top + c.t.length * titleHeight + (c.t.length > 0 ? GAP : 0)
        regions.push({ box: { left, top: bodyTop, width, height: c.b.length * lineHeight }, target: { kind: 'field', elementId: model._id, field: 'body' }, text: body, font: style.font, multiline: true, inPlace })
      }
      return regions
    }
  })
}
