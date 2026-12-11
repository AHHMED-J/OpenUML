import { describe, expect, it } from 'vitest'
import { marksOf, parseMarks, serializeMarks, withMark, type TextMark } from './marks'

describe('text highlights', () => {
  it('an old block (no marks) reads as none, and so does a damaged value', () => {
    expect(parseMarks(undefined)).toEqual([])
    expect(parseMarks('')).toEqual([])
    expect(parseMarks('{not json')).toEqual([])
    expect(parseMarks('[{"field":"nope","start":0,"end":3,"color":"#ffe066"}]')).toEqual([])
  })

  it('a highlight is saved and read back as it was', () => {
    const marks = withMark([], 'body', 2, 9, '#9be7a0')
    expect(parseMarks(serializeMarks(marks))).toEqual(marks)
    expect(serializeMarks([])).toBe('')
  })

  it('highlighting over an earlier one replaces it there and keeps the rest of it', () => {
    const first = withMark([], 'body', 0, 10, '#ffe066')
    const second = withMark(first, 'body', 4, 6, '#8fd3ff')
    expect(second).toEqual([
      { field: 'body', start: 0, end: 4, color: '#ffe066' },
      { field: 'body', start: 4, end: 6, color: '#8fd3ff' },
      { field: 'body', start: 6, end: 10, color: '#ffe066' }
    ])
  })

  it('a null color clears the range; another field is not touched', () => {
    const marks: TextMark[] = [...withMark([], 'name', 0, 4, '#ffe066'), ...withMark([], 'body', 0, 4, '#ffe066')]
    const cleared = withMark(marks, 'body', 0, 4, null)
    expect(marksOf(cleared, 'body')).toEqual([])
    expect(marksOf(cleared, 'name')).toHaveLength(1)
  })
})
