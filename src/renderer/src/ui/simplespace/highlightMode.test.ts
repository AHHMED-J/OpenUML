import { it, expect } from 'vitest'
import { markerCursor } from './highlightMode'

it('the marker cursor is drawn in the chosen color, with its hotspot at the pen tip', () => {
  const cursor = markerCursor('#9be7a0')
  expect(cursor).toContain(encodeURIComponent('#9be7a0'))
  expect(cursor.endsWith('3 21, text')).toBe(true)
})
