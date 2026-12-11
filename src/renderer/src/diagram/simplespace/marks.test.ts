import { describe, expect, it } from 'vitest'
import { adjustMarks, marksOf, parseMarks, serializeMarks, withMark, type TextMark } from './marks'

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

describe('marks follow the text as it is edited', () => {
  const mark = (start: number, end: number): TextMark => ({ field: 'body', start, end, color: '#ffe066' })
  const range = (ms: TextMark[]) => ms.map((m) => [m.start, m.end])
  // "abcdefghij": the mark covers "defg" (3..7)
  const text = 'abcdefghij'

  it('typing before a mark moves it', () => {
    expect(range(adjustMarks([mark(3, 7)], 'body', text, 'XYabcdefghij'))).toEqual([[5, 9]])
  })

  it('typing inside a mark stretches it', () => {
    expect(range(adjustMarks([mark(3, 7)], 'body', text, 'abcdeQfghij'))).toEqual([[3, 8]])
  })

  it('typing right after a mark leaves it as it was', () => {
    expect(range(adjustMarks([mark(3, 7)], 'body', text, 'abcdefgXhij'))).toEqual([[3, 7]])
  })

  it('deleting inside a mark shortens it; deleting before it moves it', () => {
    expect(range(adjustMarks([mark(3, 7)], 'body', text, 'abcdfghij'))).toEqual([[3, 6]])
    expect(range(adjustMarks([mark(3, 7)], 'body', text, 'bcdefghij'))).toEqual([[2, 6]])
  })

  it('a mark whose whole text is deleted disappears', () => {
    expect(adjustMarks([mark(3, 7)], 'body', text, 'abchij')).toEqual([])
  })

  it('the other field is not moved', () => {
    const name: TextMark = { field: 'name', start: 3, end: 7, color: '#ffe066' }
    expect(adjustMarks([name], 'body', text, 'XYabcdefghij')).toEqual([name])
  })
})
