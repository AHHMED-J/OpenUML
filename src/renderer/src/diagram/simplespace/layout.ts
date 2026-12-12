/**
 * Layout of a Simple Space block: a title (bold) and a paragraph under it, either of them optional,
 * wrapped to the block and centered. The paragraph sits right under the title, with no gap: the Enter
 * that moves from the title to the paragraph marks the change only (the style tells them apart).
 * Rounded or square corners (`square`). Text is edited in place.
 */
import type { NodeView } from '../../model'
import type { Rect, TextMeasurer } from '../core'
import { DEFAULT_FONT, withFontStyle } from '../core'
import { nodeLayout, styleOf } from '../layout/helpers'
import type { EditRegion, LayoutContext, NodeLayout, TextLine } from '../layout/types'
import { liveTextOf, frozenTextSize } from '../editor/liveText'
import { fitText } from './fit'
import { adjustMarks, marksOf, parseMarks } from './marks'
import { imageOf } from './image'
import { SIMPLESPACE_TITLE_SYNTAX } from './quickEdit'

export interface BlockData {
  readonly lines: readonly TextLine[]
  /** Highlighted parts of the text: a colored box behind each highlighted run. */
  readonly highlights?: ReadonlyArray<{ readonly rect: Rect; readonly color: string }>
  readonly square: boolean
  /** A note: no title (its text and, if it has one, a picture), with a folded corner. */
  readonly note?: boolean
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

/**
 * The text size of a block in its own units (the size it shows at the zoom it was made at): a block made zoomed out
 * stores a larger size for the same look, so the stored size is divided by the block's scale.
 */
export function blockTextSize(view: { readonly [key: string]: unknown }): number {
  const size = (view['font'] as { size?: unknown } | undefined)?.size
  return typeof size === 'number' && size > 0 ? size / scaleOf(view) : DEFAULT_FONT.size
}

/** A size in the block's units, as it is stored on the block (see `blockTextSize`). */
export function storedTextSize(view: { readonly [key: string]: unknown }, size: number): number {
  return Math.round(size * scaleOf(view) * 100) / 100
}

/**
 * Whether the block's text size is the automatic one (the text grows to fill the block): the default size, in the
 * block's units. A block made at another zoom stores that size rounded, so half a point either way still counts.
 */
export function isAutoTextSize(view: { readonly [key: string]: unknown }): boolean {
  const size = (view['font'] as { size?: unknown } | undefined)?.size
  return typeof size !== 'number' || Math.abs(size - DEFAULT_FONT.size * scaleOf(view)) <= 0.5
}

/** The size the block's text is drawn at, in the block's units (with an automatic size, the size it grew to). */
export function drawnTextSize(view: NodeView, measurer: TextMeasurer): number {
  const lines = layoutBlock(view, { measurer } as LayoutContext).data.lines
  const size = lines[lines.length - 1]?.font.size
  return size === undefined ? blockTextSize(view) : Math.round((size / scaleOf(view)) * 10) / 10
}

const BASE_PAD = 12
/** The inner margin of the text: a share of the block's shorter side, between these (in units of the block's scale). */
const TEXT_PAD_SHARE = 0.03
const TEXT_PAD_MIN = 3
const TEXT_PAD_MAX = 10
/**
 * Lines are drawn centered on their em box, where the letters sit low: the top line's letters start about
 * 18% of its height under its top, while the descenders of the bottom line reach its bottom. The text is
 * lifted by half of that so the space over the first letters and under the last ones is the same.
 */
const INK_LIFT_SHARE = 0.09
/** Without a text size of its own, a block's text may grow to this many times the default size to fill it. */
const AUTO_TEXT_MAX_SCALE = 4
const BASE_MIN = { width: 80, height: 44 }
/** Height a picture takes: a share of the block, at least this much. */
const BASE_IMAGE_MIN = 60
/** The least a picture is shrunk to when the text under it needs the room (the letters get smaller after that). */
const BASE_IMAGE_FLOOR = 24
const IMAGE_SHARE = 0.55

export function layoutBlock(view: NodeView, ctx: LayoutContext): NodeLayout<BlockData> {
  const style = styleOf(view)
  /** Paddings, minimums and strokes scale with the block (blocks made when zoomed out or in are the same size on screen). */
  const k = scaleOf(view)
  const PAD = BASE_PAD * k
  const MIN = { width: BASE_MIN.width * k, height: BASE_MIN.height * k }
  const IMAGE_MIN = BASE_IMAGE_MIN * k
  const IMAGE_FLOOR = BASE_IMAGE_FLOOR * k
  const model = view.model
  // While the text is typed in place, the typed text is the text (see `liveText.ts`).
  const live = liveTextOf(view._id)
  // A note is text only: its title is never shown or edited.
  const note = model?.['note'] === true
  const title = note ? '' : (live?.['name'] ?? (typeof model?.['name'] === 'string' ? (model['name'] as string) : ''))
  const body = live?.['body'] ?? (typeof model?.['body'] === 'string' ? (model['body'] as string) : '')
  const frozenSize = frozenTextSize(view._id)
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
  // A text being typed keeps the size it had when the typing began.
  const baseFont = frozenSize !== undefined ? { ...style.font, size: frozenSize } : style.font
  const titleFont = withFontStyle(baseFont, true, false)
  /**
   * The text's margin inside a block: small, and a share of the block's shorter side (so a wide block
   * and a tall one keep the text away from their borders alike).
   */
  const textPadOf = (box: Rect): number => Math.min(TEXT_PAD_MAX * k, Math.max(TEXT_PAD_MIN * k, Math.min(box.width, box.height) * TEXT_PAD_SHARE))
  // A text size the user set is the most the text grows to; without one the text fills the block (up to a multiple of the default).
  const maxScale = frozenSize !== undefined || !isAutoTextSize(view) ? 1 : AUTO_TEXT_MAX_SCALE
  /**
   * A title alone is centered in the block. Once the paragraph is being written (its field is open, even empty), the
   * title moves up to make room for its first line.
   */
  const bodyOpen = live?.['body'] !== undefined
  // While the text is edited, the text area is kept even when it is empty (the caret and the hint go there).
  const editing = live !== undefined
  /** Width of the text inside a block of this box (a picture's block keeps its own margin). */
  const textWidth = (box: Rect): number => Math.max(10 * k, box.width - (picture ? PAD : textPadOf(box)) * 2)
  /** The title and paragraph inside a block's text area of `room` height: broken into lines, sized to fill it, cut if needed. */
  const content = (box: Rect, room: number) =>
    fitText({ title, body, width: textWidth(box), room, titleFont, bodyFont: baseFont, measurer: ctx.measurer, maxScale, reserveBody: title !== '' })
  /** The height the text needs at its own size (a line of the title at least: where an empty text is typed). */
  const naturalHeight = (width: number): number => {
    const f = fitText({ title, body, width, room: Infinity, titleFont, bodyFont: baseFont, measurer: ctx.measurer, maxScale: 1, reserveBody: title !== '' })
    return Math.max(f.height, f.titleHeight)
  }
  // While the text is typed, the block grows to the widest word (up to 3 times its stored width; a longer
  // word is then broken by characters) and to the height the text needs. Otherwise the text fills the block.
  const grownWidth = (() => {
    if (picture || frozenSize === undefined) return MIN.width
    const base = view.width ?? 0
    const widest = (text: string, font: typeof titleFont): number =>
      Math.max(0, ...text.split(/\s+/).map((w) => (w === '' ? 0 : ctx.measurer.measure(w, font).width)))
    const need = Math.max(widest(title, titleFont), widest(body, baseFont)) + textPadOf({ left: 0, top: 0, width: base, height: view.height ?? 0 }) * 2
    return Math.ceil(Math.min(Math.max(base, need), base * 3))
  })()
  const minHeight = (() => {
    // A picture's block keeps room for its picture; while its text is typed it grows to hold the text under it.
    if (picture) return Math.max(IMAGE_MIN + PAD * 3, frozenSize === undefined ? 0 : Math.ceil(IMAGE_MIN + PAD * 3 + naturalHeight(Math.max(10 * k, (view.width ?? 0) - PAD * 2))))
    if (frozenSize === undefined) return MIN.height
    // The margin depends on the block's height, which depends on the margin: a few rounds settle it.
    let height = view.height ?? 0
    for (let round = 0; round < 4; round++) {
      const pad = textPadOf({ left: 0, top: 0, width: grownWidth, height })
      const needed = fitText({ title, body, width: Math.max(10 * k, grownWidth - pad * 2), room: Infinity, titleFont, bodyFont: baseFont, measurer: ctx.measurer, maxScale: 1, reserveBody: title !== '' })
      height = Math.max(MIN.height, Math.ceil(needed.height + pad * 2))
    }
    return height
  })()
  /**
   * Where the picture goes and the room left under it for the text. With text (or while it is typed), the height is
   * shared: the picture takes its share, less when the text needs the room (down to IMAGE_FLOOR), and the text the rest
   * (its letters get smaller when even then it does not fit). `textTop`/`textRoom` is the band the text is centered in;
   * `room` the height the lines may take.
   */
  const split = (box: Rect): { image: Rect | null; textTop: number; textRoom: number; room: number } => {
    if (!picture) return { image: null, textTop: box.top, textRoom: box.height, room: box.height - textPadOf(box) * 2 }
    const hasText = title !== '' || body !== '' || editing
    const imageWidth = Math.max(0, box.width - PAD * 2)
    if (!hasText) {
      // Only the picture: it takes the block. The (empty) text area is over it, inside the block; opening the text makes room under the picture.
      const inner = Math.max(0, box.height - PAD * 2)
      return { image: { left: box.left + PAD, top: box.top + PAD, width: imageWidth, height: inner }, textTop: box.top + PAD, textRoom: inner, room: inner }
    }
    const free = box.height - PAD * 3
    const share = Math.max(IMAGE_FLOOR, Math.round(box.height * IMAGE_SHARE))
    const h = Math.max(0, Math.min(share, Math.max(IMAGE_FLOOR, free - naturalHeight(textWidth(box))), free))
    const image = { left: box.left + PAD, top: box.top + PAD, width: imageWidth, height: h }
    const textTop = image.top + h + PAD
    const textRoom = Math.max(0, box.top + box.height - PAD - textTop)
    return { image, textTop, textRoom, room: textRoom }
  }
  /** The height the text is centered on: a title alone is centered by itself (the line kept for its paragraph is not counted). */
  const centeredHeight = (c: { title: readonly string[]; body: readonly string[]; titleHeight: number; height: number }): number =>
    c.title.length > 0 && c.body.length === 0 && !bodyOpen ? c.title.length * c.titleHeight : c.height
  /** How far the lines are lifted so the letters keep the same space to the top and the bottom. */
  const inkLift = (c: { title: readonly string[]; body: readonly string[]; titleHeight: number; lineHeight: number }): number =>
    (c.title.length > 0 ? c.titleHeight : c.body.length > 0 ? c.lineHeight : 0) * INK_LIFT_SHARE
  return nodeLayout<BlockData>(view, {
    minWidth: grownWidth,
    minHeight,
    outline: 'rect',
    style,
    data: (box) => {
      const s = split(box)
      const c = content(box, s.room)
      const pad = picture ? PAD : textPadOf(box)
      let y = s.textTop + (s.textRoom - centeredHeight(c)) / 2 - inkLift(c)
      const lines: TextLine[] = []
      const highlights: Array<{ rect: Rect; color: string }> = []
      // Marks follow the text as it is typed: the texts shown are the live ones, so the marks are moved from the stored text to them.
      const storedName = typeof model?.['name'] === 'string' ? (model['name'] as string) : ''
      const storedBody = typeof model?.['body'] === 'string' ? (model['body'] as string) : ''
      const marks = adjustMarks(adjustMarks(parseMarks(model?.['marks']), 'name', storedName, title), 'body', storedBody, body)
      const place = (rows: readonly string[], font: typeof style.font, h: number, field: 'name' | 'body'): void => {
        // Each row is a run of the field's text: its offset is found in order, so a highlight lands on the right characters.
        const source = field === 'name' ? title : body
        const rowWidth = Math.max(0, box.width - pad * 2)
        let cursor = 0
        for (const text of rows) {
          const at = source.indexOf(text, cursor)
          const start = at >= 0 ? at : cursor
          cursor = start + text.length
          lines.push({ text, font, align: 'center', box: { left: box.left + pad, top: y, width: rowWidth, height: h }, source: { field, start } })
          const x0 = box.left + pad + (rowWidth - ctx.measurer.measure(text, font).width) / 2
          for (const m of marksOf(marks, field)) {
            const a = Math.max(m.start, start)
            const b = Math.min(m.end, start + text.length)
            if (a >= b) continue
            const left = x0 + ctx.measurer.measure(text.slice(0, a - start), font).width
            const width = ctx.measurer.measure(text.slice(a - start, b - start), font).width
            highlights.push({ rect: { left, top: y, width, height: h }, color: m.color })
          }
          y += h
        }
      }
      place(c.title, c.titleFont, c.titleHeight, 'name')
      y += c.gap
      place(c.body, c.bodyFont, c.lineHeight, 'body')
      return { lines, square, inside, scale: k, ...(note ? { note: true } : {}), ...(highlights.length > 0 ? { highlights } : {}), ...(picture && s.image ? { image: { href: picture, box: s.image } } : {}) }
    },
    regions: (box): EditRegion[] => {
      if (!model) return []
      const s = split(box)
      const c = content(box, s.room)
      const top = s.textTop + (s.textRoom - centeredHeight(c)) / 2 - inkLift(c)
      const pad = picture ? PAD : textPadOf(box)
      const left = box.left + pad
      const width = Math.max(0, box.width - pad * 2)
      const inPlace = { color: style.fontColor, background: style.fillColor }
      if (note) {
        // A note has one region: its text (no title to edit).
        const rows = Math.max(1, c.body.length)
        return [{ box: { left, top, width, height: rows * c.lineHeight }, target: { kind: 'field', elementId: model._id, field: 'body' }, text: body, font: c.bodyFont, multiline: true, inPlace, lineHeight: c.lineHeight }]
      }
      const regions: EditRegion[] = []
      const titleRows = c.title.length
      const { titleHeight, lineHeight, titleFont: tFont, bodyFont: bFont } = c
      // An empty block offers its title; a block with a paragraph only edits that paragraph.
      if (titleRows > 0 || c.body.length === 0) {
        const h = Math.max(titleHeight, titleRows * titleHeight)
        // An empty title is the title's line, centered, at the size it is typed at (where the hint and the caret go).
        regions.push({ box: { left, top: titleRows > 0 ? top : s.textTop + (s.textRoom - h) / 2 - h * INK_LIFT_SHARE, width, height: h }, target: { kind: 'custom', elementId: model._id, syntax: SIMPLESPACE_TITLE_SYNTAX }, text: title, font: tFont, inPlace, enterNext: true, lineHeight: titleHeight })
      }
      if (c.body.length > 0) {
        const bodyTop = top + titleRows * titleHeight + c.gap
        regions.push({ box: { left, top: bodyTop, width, height: c.body.length * lineHeight }, target: { kind: 'field', elementId: model._id, field: 'body' }, text: body, font: bFont, multiline: true, inPlace, lineHeight })
      } else if (title === '') {
        // No title and no paragraph yet: Enter on the (empty) title moves on to the paragraph, in the same place.
        const first = regions[0]
        if (first) regions.push({ box: first.box, target: { kind: 'field', elementId: model._id, field: 'body' }, text: body, font: bFont, multiline: true, inPlace, lineHeight })
      } else if (titleRows > 0) {
        // A title without a drawn paragraph: one line under it, where the paragraph is written (opening it moves the title up
        // to make that room). The paragraph may be there but cut (no room for it): the field still holds all of it, so typing
        // never replaces it. The line stays inside the text area.
        const bodyTop = Math.min(top + titleRows * titleHeight + c.gap, s.textTop + s.textRoom - lineHeight)
        regions.push({ box: { left, top: bodyTop, width, height: lineHeight }, target: { kind: 'field', elementId: model._id, field: 'body' }, text: body, font: bFont, multiline: true, inPlace, lineHeight })
      }
      return regions
    }
  })
}
