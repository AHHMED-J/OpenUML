/**
 * Where the caret and the selection of an in-place text edit are drawn. They come from the text the diagram
 * draws (each line is a <text> with the offset of its first character in the field), not from the editing
 * field, so they sit on the drawn letters whatever the field's own metrics are.
 *
 * The geometry is computed from plain rectangles (`inPlaceGeometry`); `drawnRowsOf` only reads them from the
 * page. Every rectangle is in client pixels until the last step, which moves the result to the container's
 * coordinates once.
 */

export interface Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** One drawn line of a field. `chars` are the boxes of its characters; an empty line has `point` instead. */
export interface DrawnRow {
  readonly start: number
  readonly length: number
  readonly chars: readonly Box[]
  /** Where an empty line is: centred on its baseline, as tall as the font. */
  readonly point: Box
}

export interface GeometryInput {
  readonly rows: readonly DrawnRow[]
  readonly selectionStart: number
  readonly selectionEnd: number
  /** The editing field's box, used when the field draws no line at all (nothing to measure). */
  readonly fallback: Box
  /** The height of one line of the field (its font size, scaled). */
  readonly lineHeight: number
  /** The container's origin in client pixels: the result is relative to it. */
  readonly origin: { readonly left: number; readonly top: number }
}

export interface InPlaceGeometry {
  /** The caret: `height` tall, at the offset; null only when there is no room to put it. */
  readonly caret: Box
  /** One rectangle per drawn line the selection covers. */
  readonly selections: readonly Box[]
}

/** The caret when the field draws nothing: centred in the field, one line tall (the text is centred). */
export function fallbackCaret(fallback: Box, lineHeight: number): Box {
  const top = fallback.top + Math.max(0, (fallback.height - lineHeight) / 2)
  return { left: fallback.left + fallback.width / 2, top, width: 0, height: lineHeight }
}

/** The line that holds the caret at `offset`: the last line that starts at or before it. */
function rowAt(rows: readonly DrawnRow[], offset: number): DrawnRow | undefined {
  let found: DrawnRow | undefined
  for (const row of rows) if (row.start <= offset) found = row
  return found
}

function caretIn(row: DrawnRow, offset: number, lineHeight: number): Box {
  if (row.length === 0) return { left: row.point.left, top: row.point.top, width: 0, height: row.point.height }
  const local = Math.min(Math.max(0, offset - row.start), row.length)
  if (local >= row.length) {
    // After the last character of the line: the right edge of that character.
    const last = row.chars[row.length - 1] ?? row.point
    return { left: last.left + last.width, top: last.top, width: 0, height: last.height || lineHeight }
  }
  const at = row.chars[local] ?? row.point
  return { left: at.left, top: at.top, width: 0, height: at.height || lineHeight }
}

/** The selection's rectangles: one per drawn line that it covers, an empty line inside it included. */
function selectionIn(rows: readonly DrawnRow[], from: number, to: number, lineHeight: number): Box[] {
  const out: Box[] = []
  for (const row of rows) {
    if (row.length === 0) {
      // An empty line inside the selection (a line break in it): a narrow bar where its line is.
      if (from <= row.start && row.start < to) out.push({ left: row.point.left, top: row.point.top, width: row.point.height * 0.4, height: row.point.height })
      continue
    }
    const a = Math.max(from, row.start)
    const b = Math.min(to, row.start + row.length)
    if (a >= b) continue
    const first = row.chars[a - row.start] ?? row.point
    const last = row.chars[b - row.start - 1] ?? row.point
    out.push({ left: first.left, top: first.top, width: last.left + last.width - first.left, height: first.height || lineHeight })
  }
  return out
}

export function inPlaceGeometry(input: GeometryInput): InPlaceGeometry {
  const { origin } = input
  const shift = (b: Box): Box => ({ left: b.left - origin.left, top: b.top - origin.top, width: b.width, height: b.height })
  const rows = [...input.rows].sort((a, b) => a.start - b.start)
  const from = Math.min(input.selectionStart, input.selectionEnd)
  const to = Math.max(input.selectionStart, input.selectionEnd)
  if (rows.length === 0) {
    return { caret: shift(fallbackCaret(input.fallback, input.lineHeight)), selections: [] }
  }
  const row = rowAt(rows, input.selectionEnd) ?? rows[0]!
  return {
    caret: shift(caretIn(row, input.selectionEnd, input.lineHeight)),
    selections: from < to ? selectionIn(rows, from, to, input.lineHeight).map(shift) : []
  }
}

/**
 * The offset in the field of the point (client pixels) over its drawn lines: the line under the point (or the
 * nearest one), then the gap between characters nearest to it. Null when the field draws no line.
 */
export function offsetAtPoint(rows: readonly DrawnRow[], x: number, y: number): number | null {
  let best: DrawnRow | null = null
  let bestDistance = Infinity
  for (const row of rows) {
    const top = row.chars[0]?.top ?? row.point.top
    const height = row.chars[0]?.height || row.point.height
    const distance = y < top ? top - y : y > top + height ? y - top - height : 0
    if (distance < bestDistance) {
      best = row
      bestDistance = distance
    }
  }
  if (!best) return null
  for (let i = 0; i < best.chars.length; i++) {
    const c = best.chars[i]!
    if (x < c.left + c.width / 2) return best.start + i
  }
  return best.start + best.length
}

/** The drawn lines of a field of a view, read from the page (client pixels). */
export function drawnRowsOf(viewId: string, field: 'name' | 'body'): DrawnRow[] {
  const group = document.querySelector(`g[data-view-id="${CSS.escape(viewId)}"]`)
  if (!group) return []
  const rows: DrawnRow[] = []
  for (const el of group.querySelectorAll<SVGTextContentElement>(`text[data-text-field="${field}"]`)) {
    const matrix = el.getScreenCTM()
    if (!matrix) continue
    const start = Number(el.getAttribute('data-text-start'))
    if (!Number.isFinite(start)) continue
    const size = (Number(el.getAttribute('font-size')) || 16) * Math.abs(matrix.a)
    const anchor = new DOMPoint(Number(el.getAttribute('x')), Number(el.getAttribute('y'))).matrixTransform(matrix)
    const text = el.textContent ?? ''
    rows.push({
      start,
      length: text.length,
      chars: text.length > 0 ? charBoxesOf(el, text.length, matrix) : [],
      point: { left: anchor.x, top: anchor.y - size / 2, width: 0, height: size }
    })
  }
  return rows
}

function charBoxesOf(el: SVGTextContentElement, count: number, matrix: DOMMatrix): Box[] {
  const boxes: Box[] = []
  try {
    for (let i = 0; i < count; i++) {
      const e = el.getExtentOfChar(i)
      const a = new DOMPoint(e.x, e.y).matrixTransform(matrix)
      const b = new DOMPoint(e.x + e.width, e.y + e.height).matrixTransform(matrix)
      boxes.push({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) })
    }
  } catch {
    return []
  }
  return boxes
}
