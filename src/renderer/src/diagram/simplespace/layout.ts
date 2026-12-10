/**
 * Layout of a Simple Space block: a title (bold) and a paragraph under it, either of them optional,
 * wrapped to the block and centered. The paragraph sits right under the title, with no gap: the Enter
 * that moves from the title to the paragraph marks the change only (the style tells them apart).
 * Rounded or square corners (`square`). Text is edited in place.
 */
import type { NodeView } from '../../model'
import type { Rect } from '../core'
import { withFontStyle, wrapText } from '../core'
import { nodeLayout, styleOf } from '../layout/helpers'
import type { EditRegion, LayoutContext, NodeLayout, TextLine } from '../layout/types'
import { imageOf } from './image'
import { SIMPLESPACE_TITLE_SYNTAX } from './quickEdit'

export interface BlockData {
  readonly lines: readonly TextLine[]
  readonly square: boolean
  /** The picture and where it is drawn (above the text), when the block has one. */
  readonly image?: { readonly href: string; readonly box: Rect }
  /** Blocks inside this one (shown as a small badge). */
  readonly inside: number
  /** A picture on the canvas: only the picture, filling the block. */
  readonly bare?: boolean
  /** Size factor of strokes, corners and the badge. */
  readonly scale: number
}

/** The `scale` of a Simple Space view (1 = a block made at 100% zoom). */
export function scaleOf(view: { readonly [key: string]: unknown }): number {
  const k = view['scale']
  return typeof k === 'number' && k > 0 && Number.isFinite(k) ? k : 1
}

const BASE_PAD = 12
const BASE_MIN = { width: 80, height: 44 }
/** Height a picture takes: a share of the block, at least this much. */
const BASE_IMAGE_MIN = 60
const IMAGE_SHARE = 0.55

export function layoutBlock(view: NodeView, ctx: LayoutContext): NodeLayout<BlockData> {
  const style = styleOf(view)
  /** Paddings, minimums and strokes scale with the block (blocks made when zoomed out or in are the same size on screen). */
  const k = scaleOf(view)
  const PAD = BASE_PAD * k
  const MIN = { width: BASE_MIN.width * k, height: BASE_MIN.height * k }
  const IMAGE_MIN = BASE_IMAGE_MIN * k
  const model = view.model
  const title = typeof model?.['name'] === 'string' ? (model['name'] as string) : ''
  const body = typeof model?.['body'] === 'string' ? (model['body'] as string) : ''
  const square = model?.['square'] === true
  const picture = imageOf(model?.['image'])
  if (model?.['bare'] === true && picture) {
    // A bare picture: the picture fills the block; nothing else is drawn or edited in it.
    return nodeLayout<BlockData>(view, {
      minWidth: 16,
      minHeight: 16,
      outline: 'rect',
      style,
      data: (box) => ({ lines: [], square: true, inside: 0, scale: scaleOf(view), bare: true, image: { href: picture, box } }),
      regions: () => []
    })
  }
  const inside = Array.isArray(model?.['blocks']) ? (model['blocks'] as unknown[]).length : 0
  const titleFont = withFontStyle(style.font, true, false)
  const lineHeight = Math.max(1, ctx.measurer.measure('Ag', style.font).height)
  const titleHeight = Math.max(1, ctx.measurer.measure('Ag', titleFont).height)
  const rows = (text: string, width: number, font: typeof style.font): string[] => (text === '' ? [] : wrapText(text, Math.max(10 * k, width - PAD * 2), font, ctx.measurer))
  /** Both blocks of text with their rows, for a block `width` wide. */
  const content = (width: number): { t: string[]; b: string[]; height: number } => {
    const t = rows(title, width, titleFont)
    const b = rows(body, width, style.font)
    const height = t.length * titleHeight + b.length * lineHeight
    return { t, b, height }
  }
  const textMin = content(Math.max(MIN.width, Math.round(view.width ?? 0))).height
  const minHeight = Math.max(MIN.height, picture ? textMin + IMAGE_MIN + PAD * 3 : textMin + PAD * 2)
  /** Where the picture goes and the room left under it for the text. */
  const split = (box: Rect, textHeight: number): { image: Rect | null; textTop: number; textRoom: number } => {
    if (!picture) return { image: null, textTop: box.top, textRoom: box.height }
    const room = box.height - PAD * 3 - textHeight
    const h = textHeight > 0 ? Math.max(IMAGE_MIN, Math.min(room, Math.round(box.height * IMAGE_SHARE))) : box.height - PAD * 2
    const image = { left: box.left + PAD, top: box.top + PAD, width: Math.max(0, box.width - PAD * 2), height: h }
    const textTop = image.top + h + PAD
    return { image, textTop, textRoom: box.top + box.height - textTop }
  }
  return nodeLayout<BlockData>(view, {
    minWidth: MIN.width,
    minHeight,
    outline: 'rect',
    style,
    data: (box) => {
      const c = content(box.width)
      const s = split(box, c.height)
      let y = s.textTop + (s.textRoom - c.height) / 2 - (picture ? PAD / 2 : 0)
      const lines: TextLine[] = []
      const place = (rows: string[], font: typeof style.font, h: number): void => {
        for (const text of rows) {
          lines.push({ text, font, align: 'center', box: { left: box.left + PAD, top: y, width: Math.max(0, box.width - PAD * 2), height: h } })
          y += h
        }
      }
      place(c.t, titleFont, titleHeight)
      place(c.b, style.font, lineHeight)
      return { lines, square, inside, scale: k, ...(picture && s.image ? { image: { href: picture, box: s.image } } : {}) }
    },
    regions: (box): EditRegion[] => {
      if (!model) return []
      const c = content(box.width)
      const s = split(box, c.height)
      const top = s.textTop + (s.textRoom - c.height) / 2 - (picture ? PAD / 2 : 0)
      const left = box.left + PAD
      const width = Math.max(0, box.width - PAD * 2)
      const inPlace = { color: style.fontColor, background: style.fillColor }
      const regions: EditRegion[] = []
      // An empty block offers its title; a block with a paragraph only edits that paragraph.
      if (c.t.length > 0 || c.b.length === 0) {
        const h = Math.max(titleHeight, c.t.length * titleHeight)
        regions.push({ box: { left, top: c.t.length > 0 ? top : s.textTop + (s.textRoom - h) / 2, width, height: h }, target: { kind: 'custom', elementId: model._id, syntax: SIMPLESPACE_TITLE_SYNTAX }, text: title, font: titleFont, inPlace, enterNext: true })
      }
      if (c.b.length > 0) {
        const bodyTop = top + c.t.length * titleHeight
        regions.push({ box: { left, top: bodyTop, width, height: c.b.length * lineHeight }, target: { kind: 'field', elementId: model._id, field: 'body' }, text: body, font: style.font, multiline: true, inPlace })
      } else if (title === '') {
        // No title and no paragraph yet: Enter on the (empty) title moves on to the paragraph, in the same place.
        const first = regions[0]
        if (first) regions.push({ box: first.box, target: { kind: 'field', elementId: model._id, field: 'body' }, text: '', font: style.font, multiline: true, inPlace })
      } else if (c.t.length > 0) {
        // A title without a paragraph: one empty line under it, where the paragraph is written (no layout change).
        const bodyTop = top + c.t.length * titleHeight
        regions.push({ box: { left, top: bodyTop, width, height: lineHeight }, target: { kind: 'field', elementId: model._id, field: 'body' }, text: '', font: style.font, multiline: true, inPlace })
      }
      return regions
    }
  })
}
