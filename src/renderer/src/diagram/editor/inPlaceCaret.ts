/**
 * Where the caret and the selection of an in-place text edit are drawn. They are read from the text the
 * diagram draws (each line is a <text> with its offset in the field), not from the editing field, so the
 * caret sits on the drawn letters whatever the field's own font metrics are. Coordinates are client pixels.
 */

export interface ScreenRect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface InPlaceGeometry {
  /** The caret: a line `height` tall, at the offset; null when the text has no drawn line to measure. */
  readonly caret: ScreenRect | null
  /** One rectangle per drawn line the selection covers. */
  readonly selections: readonly ScreenRect[]
}

interface DrawnRow {
  readonly element: SVGTextContentElement
  readonly start: number
  readonly length: number
}

/** The drawn rows of a field, in order, found in the view's group. */
function rowsOf(viewId: string, field: string): DrawnRow[] {
  const group = document.querySelector(`g[data-view-id="${CSS.escape(viewId)}"]`)
  if (!group) return []
  const rows: DrawnRow[] = []
  for (const el of group.querySelectorAll<SVGTextContentElement>(`text[data-text-field="${field}"]`)) {
    const start = Number(el.getAttribute('data-text-start'))
    const length = el.textContent?.length ?? 0
    if (length > 0 && Number.isFinite(start)) rows.push({ element: el, start, length })
  }
  return rows
}

/** A character's box in client pixels. */
function charBox(row: DrawnRow, index: number): ScreenRect | null {
  const extent = row.element.getExtentOfChar(index)
  const matrix = row.element.getScreenCTM()
  if (!matrix) return null
  const a = new DOMPoint(extent.x, extent.y).matrixTransform(matrix)
  const b = new DOMPoint(extent.x + extent.width, extent.y + extent.height).matrixTransform(matrix)
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
}

/** The caret before the character at `offset` of the field (or after the last one at the end of the text). */
function caretOf(rows: readonly DrawnRow[], offset: number): ScreenRect | null {
  const row = rows.find((r) => offset < r.start + r.length) ?? rows.at(-1)
  if (!row) return null
  if (offset >= row.start + row.length) {
    // After the last character of the row: the right edge of its last character.
    const last = charBox(row, row.length - 1)
    return last && { left: last.left + last.width, top: last.top, width: 0, height: last.height }
  }
  const at = charBox(row, Math.max(0, offset - row.start))
  return at && { left: at.left, top: at.top, width: 0, height: at.height }
}

/** The selection's rectangles: one per drawn line that it covers. */
function selectionOf(rows: readonly DrawnRow[], from: number, to: number): ScreenRect[] {
  const out: ScreenRect[] = []
  for (const row of rows) {
    const a = Math.max(from, row.start)
    const b = Math.min(to, row.start + row.length)
    if (a >= b) continue
    const first = charBox(row, a - row.start)
    const lastChar = charBox(row, b - row.start - 1)
    if (!first || !lastChar) continue
    out.push({ left: first.left, top: first.top, width: lastChar.left + lastChar.width - first.left, height: first.height })
  }
  return out
}

/**
 * The caret and selection of a field edited in place, read from its drawn lines. `fallback` is used when the
 * field has no drawn line yet (an empty field): the caret then sits in the given box.
 */
export function inPlaceGeometry(viewId: string, field: 'name' | 'body', selectionStart: number, selectionEnd: number, fallback: ScreenRect): InPlaceGeometry {
  const rows = rowsOf(viewId, field)
  if (rows.length === 0) {
    const x = fallback.left + fallback.width / 2
    return { caret: { left: x, top: fallback.top, width: 0, height: fallback.height }, selections: [] }
  }
  const from = Math.min(selectionStart, selectionEnd)
  const to = Math.max(selectionStart, selectionEnd)
  return {
    caret: caretOf(rows, selectionEnd),
    selections: from < to ? selectionOf(rows, from, to) : []
  }
}
