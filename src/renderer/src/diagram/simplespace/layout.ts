/** Layout of a Simple Space block: a rounded rectangle with its text centered and wrapped. */
import type { NodeView } from '../../model'
import { wrapText } from '../core'
import { nameOf, nodeLayout, styleOf } from '../layout/helpers'
import type { LayoutContext, NodeLayout, TextLine } from '../layout/types'

export interface BlockData {
  readonly lines: readonly TextLine[]
  /** Blocks inside this one (shown as a small badge). */
  readonly inside: number
}

const PAD = 10
const MIN = { width: 80, height: 44 }

export function layoutBlock(view: NodeView, ctx: LayoutContext): NodeLayout<BlockData> {
  const style = styleOf(view)
  const name = nameOf(view.model)
  const model = view.model
  const inside = Array.isArray(model?.['blocks']) ? (model['blocks'] as unknown[]).length : 0
  const widest = Math.max(MIN.width, Math.round(view.width ?? 0))
  const rows = (width: number): string[] => (name === '' ? [] : wrapText(name, Math.max(10, width - PAD * 2), style.font, ctx.measurer))
  const size = ctx.measurer.measure('Ag', style.font)
  const lineHeight = Math.max(1, size.height)
  const textHeight = (n: number): number => n * lineHeight
  const wrapped = rows(widest)
  const minHeight = Math.max(MIN.height, textHeight(wrapped.length) + PAD * 2)
  return nodeLayout<BlockData>(view, {
    minWidth: MIN.width,
    minHeight,
    outline: 'rect',
    style,
    data: (box) => {
      const text = rows(box.width)
      const top = box.top + (box.height - textHeight(text.length)) / 2
      const lines = text.map<TextLine>((t, i) => ({
        text: t,
        font: style.font,
        align: 'center',
        box: { left: box.left + PAD, top: top + i * lineHeight, width: Math.max(0, box.width - PAD * 2), height: lineHeight }
      }))
      return { lines, inside }
    },
    // Only the text edits inline; the rest of the block enters it.
    regions: (box) => {
      if (!model) return []
      const text = rows(box.width)
      const textWidth = Math.min(box.width - PAD * 2, Math.max(24, ...text.map((t) => ctx.measurer.measure(t, style.font).width)))
      const height = Math.max(lineHeight, textHeight(text.length))
      return [
        {
          box: { left: box.left + (box.width - textWidth) / 2, top: box.top + (box.height - height) / 2, width: textWidth, height },
          target: { kind: 'name', elementId: model._id },
          text: name,
          font: style.font,
          multiline: true
        }
      ]
    }
  })
}
