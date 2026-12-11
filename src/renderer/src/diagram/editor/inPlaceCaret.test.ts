/** The caret and the selection of an in-place edit: they sit on the drawn text, and move to the container's coordinates once. */
import { describe, expect, it } from 'vitest'
import { fallbackCaret, inPlaceGeometry, offsetAtPoint, type Box, type DrawnRow } from './inPlaceCaret'

/** A row of `text` drawn at x from `left`, every character `w` wide and `h` tall, on line `top`. */
function row(start: number, text: string, left: number, top: number, w = 10, h = 20): DrawnRow {
  const chars = [...text].map((_, i) => ({ left: left + i * w, top, width: w, height: h }))
  return { start, length: text.length, chars, point: { left: left + (text.length * w) / 2, top, width: 0, height: h } }
}

const origin = { left: 0, top: 0 }
const fallback: Box = { left: 100, top: 50, width: 200, height: 60 }

describe('the in-place caret', () => {
  it('sits at the right edge of the last drawn character, at the end of the text', () => {
    const r = row(0, 'Hola', 100, 60)
    const g = inPlaceGeometry({ rows: [r], selectionStart: 4, selectionEnd: 4, fallback, lineHeight: 20, origin })
    expect(g.caret).toEqual({ left: 140, top: 60, width: 0, height: 20 })
  })

  it('sits before the character at its offset', () => {
    const g = inPlaceGeometry({ rows: [row(0, 'Hola', 100, 60)], selectionStart: 2, selectionEnd: 2, fallback, lineHeight: 20, origin })
    expect(g.caret.left).toBe(120)
  })

  it('at the start of a wrapped line is at the start of that line, not the end of the one before', () => {
    const rows = [row(0, 'uno ', 100, 60), row(4, 'dos', 100, 80)]
    const g = inPlaceGeometry({ rows, selectionStart: 4, selectionEnd: 4, fallback, lineHeight: 20, origin })
    expect(g.caret).toEqual({ left: 100, top: 80, width: 0, height: 20 })
  })

  it('after a line break is on the empty line that follows it, centred where that line is', () => {
    const rows = [row(0, 'uno', 100, 60), { start: 4, length: 0, chars: [], point: { left: 200, top: 80, width: 0, height: 20 } }]
    const g = inPlaceGeometry({ rows, selectionStart: 4, selectionEnd: 4, fallback, lineHeight: 20, origin })
    expect(g.caret).toEqual({ left: 200, top: 80, width: 0, height: 20 })
  })

  it('before the line break is at the end of the line that holds it', () => {
    const rows = [row(0, 'uno', 100, 60), { start: 4, length: 0, chars: [], point: { left: 200, top: 80, width: 0, height: 20 } }]
    const g = inPlaceGeometry({ rows, selectionStart: 3, selectionEnd: 3, fallback, lineHeight: 20, origin })
    expect(g.caret.left).toBe(130)
    expect(g.caret.top).toBe(60)
  })

  it('with nothing drawn (an empty field, or a field after Enter) is centred in the field, one line tall', () => {
    const g = inPlaceGeometry({ rows: [], selectionStart: 0, selectionEnd: 0, fallback, lineHeight: 20, origin })
    expect(g.caret).toEqual({ left: 200, top: 70, width: 0, height: 20 })
    expect(g.caret.height).toBe(20)
  })

  it('is moved to the container coordinates once: a field that starts at the origin keeps its place', () => {
    // Regression: the fallback was converted twice, so an empty field landed far left of and above its block.
    const containerOrigin = { left: 560, top: 100 }
    const clientFallback: Box = { left: 660, top: 150, width: 200, height: 60 }
    const g = inPlaceGeometry({ rows: [], selectionStart: 0, selectionEnd: 0, fallback: clientFallback, lineHeight: 20, origin: containerOrigin })
    expect(g.caret).toEqual({ left: 200, top: 70, width: 0, height: 20 })
    const r = row(0, 'Hola', 660, 160)
    const drawn = inPlaceGeometry({ rows: [r], selectionStart: 4, selectionEnd: 4, fallback: clientFallback, lineHeight: 20, origin: containerOrigin })
    expect(drawn.caret.left).toBe(100 + 40)
    expect(drawn.caret.top).toBe(60)
  })

  it('a selection covers the drawn characters of each line it crosses', () => {
    const rows = [row(0, 'uno ', 100, 60), row(4, 'dos', 100, 80)]
    const g = inPlaceGeometry({ rows, selectionStart: 1, selectionEnd: 6, fallback, lineHeight: 20, origin })
    expect(g.selections).toEqual([
      { left: 110, top: 60, width: 30, height: 20 },
      { left: 100, top: 80, width: 20, height: 20 }
    ])
  })

  it('a selection that is backwards covers the same text', () => {
    const rows = [row(0, 'Hola', 100, 60)]
    const forward = inPlaceGeometry({ rows, selectionStart: 1, selectionEnd: 3, fallback, lineHeight: 20, origin })
    const backward = inPlaceGeometry({ rows, selectionStart: 3, selectionEnd: 1, fallback, lineHeight: 20, origin })
    expect(backward.selections).toEqual(forward.selections)
  })

  it('a collapsed selection has no rectangles', () => {
    const g = inPlaceGeometry({ rows: [row(0, 'Hola', 100, 60)], selectionStart: 2, selectionEnd: 2, fallback, lineHeight: 20, origin })
    expect(g.selections).toEqual([])
  })

  it('the fallback caret is one line tall even when the field is taller', () => {
    expect(fallbackCaret({ left: 0, top: 0, width: 100, height: 200 }, 20)).toEqual({ left: 50, top: 90, width: 0, height: 20 })
  })
})

describe('offsetAtPoint', () => {
  const row = (start: number, top: number, n: number): DrawnRow => ({
    start,
    length: n,
    chars: Array.from({ length: n }, (_, i) => ({ left: 100 + i * 10, top, width: 10, height: 20 })),
    point: { left: 100, top, width: 0, height: 20 }
  })
  const rows = [row(0, 0, 6), row(7, 20, 5)]

  it('puts the caret in the gap nearest to the pointer, on the line under it', () => {
    expect(offsetAtPoint(rows, 101, 10)).toBe(0)
    expect(offsetAtPoint(rows, 126, 10)).toBe(3)
    expect(offsetAtPoint(rows, 124, 30)).toBe(9)
  })

  it('takes the nearest line above or below the text, and the end of a line right of it', () => {
    expect(offsetAtPoint(rows, 500, -15)).toBe(6)
    expect(offsetAtPoint(rows, 50, 90)).toBe(7)
  })

  it('is null when the field draws no line', () => {
    expect(offsetAtPoint([], 0, 0)).toBeNull()
  })
})
