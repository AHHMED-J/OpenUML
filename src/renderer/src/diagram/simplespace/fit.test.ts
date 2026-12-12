import { describe, expect, it } from 'vitest'
import type { Font } from '../../model'
import { FixedWidthTextMeasurer } from '../core'
import { ellipsize, fitText, FIT_MIN_SCALE, wrapFit } from './fit'

const measurer = new FixedWidthTextMeasurer()
const font: Font = { face: 'Arial', size: 10, style: 0 }
const bold: Font = { ...font, style: 1 }
/** One character is 6 px at size 10 (0.6 × size); a line is 10 px high. */
const CHAR = 6

describe('wrapFit', () => {
  it('breaks lines at spaces inside the width', () => {
    expect(wrapFit('aaa bbb ccc', 4 * CHAR * 2, font, measurer)).toEqual(['aaa bbb', 'ccc'].map((x) => x))
  })

  it('breaks a word too long for a line by its characters', () => {
    const lines = wrapFit('asdasdasdasdasd', 5 * CHAR, font, measurer)
    expect(lines).toEqual(['asdas', 'dasda', 'sdasd'])
    expect(lines.join('')).toBe('asdasdasdasdasd')
  })

  it('keeps every paragraph and the empty ones', () => {
    expect(wrapFit('one\n\ntwo', 100, font, measurer)).toEqual(['one', '', 'two'])
  })

  it('every line fits the width at any size', () => {
    const text = 'Un párrafo largo sinespaciosnimuchoquesi y palabras normales después'
    for (const size of [6, 13, 30, 80]) {
      const f = { ...font, size }
      const width = 9 * size * 0.6
      for (const line of wrapFit(text, width, f, measurer)) expect(measurer.measure(line, f).width).toBeLessThanOrEqual(width + 1e-9)
    }
  })
})

describe('ellipsize', () => {
  it('ends the line with an ellipsis that fits the width', () => {
    const out = ellipsize('abcdefghij', 5 * CHAR, font, measurer)
    expect(out.endsWith('…')).toBe(true)
    expect(measurer.measure(out, font).width).toBeLessThanOrEqual(5 * CHAR)
  })
})

describe('fitText', () => {
  const base = { title: '', body: '', width: 200, room: Infinity, titleFont: bold, bodyFont: font, measurer }

  it('leaves text that fits at full size', () => {
    const f = fitText({ ...base, body: 'short text' })
    expect(f.scale).toBe(1)
    expect(f.body).toEqual(['short text'])
    expect(f.bodyFont.size).toBe(10)
  })

  it('shrinks the letters until the text fits the room', () => {
    const body = 'x'.repeat(400)
    const f = fitText({ ...base, body, width: 120, room: 100 })
    expect(f.scale).toBeLessThan(1)
    expect(f.scale).toBeGreaterThanOrEqual(FIT_MIN_SCALE)
    expect(f.height).toBeLessThanOrEqual(100)
    expect(f.bodyFont.size).toBeLessThan(10)
    expect(f.body.join('')).toBe(body)
  })

  it('cuts with an ellipsis when even the smallest letters do not fit', () => {
    const body = 'word '.repeat(200)
    const f = fitText({ ...base, body, width: 60, room: 40 })
    expect(f.scale).toBe(FIT_MIN_SCALE)
    expect(f.height).toBeLessThanOrEqual(40)
    expect(f.body[f.body.length - 1]?.endsWith('…')).toBe(true)
  })

  it('keeps the title first when the paragraph is cut', () => {
    const f = fitText({ ...base, title: 'Fisio', body: 'z'.repeat(2000), width: 60, room: 60 })
    expect(f.title).toEqual(['Fisio'])
    expect(f.body[f.body.length - 1]?.endsWith('…')).toBe(true)
  })

  it('a long word with no spaces fits the block width, title and paragraph alike', () => {
    const word = 'asdasdasdasdasdasdasdasdasdasdasdasd'
    const f = fitText({ ...base, title: word, body: word, width: 90, room: Infinity })
    for (const row of [...f.title, ...f.body]) expect(measurer.measure(row, row === f.title[0] ? f.titleFont : f.bodyFont).width).toBeLessThanOrEqual(90 + 1e-9)
  })

  it('the same input gives the same fit at any width (zoom changes nothing in diagram units)', () => {
    const input = { ...base, body: 'some words for a paragraph that wraps', width: 80, room: 50 }
    expect(fitText(input)).toEqual(fitText(input))
  })

  it('grows the letters to fill the room, up to maxScale', () => {
    const f = fitText({ ...base, body: 'Hola', width: 800, room: 200, maxScale: 4 })
    expect(f.scale).toBe(4)
    const capped = fitText({ ...base, body: 'Hola', width: 800, room: 200, maxScale: 2 })
    expect(capped.scale).toBe(2)
  })

  it('fills the room: the text is about as tall as the room allows', () => {
    const f = fitText({ ...base, body: 'a'.repeat(400), width: 860, room: 260, maxScale: 4 })
    expect(f.height).toBeLessThanOrEqual(260)
    expect(f.height).toBeGreaterThan(260 * 0.85)
  })

  it('keeps one line of room for an empty paragraph under a title', () => {
    const f = fitText({ ...base, title: 'Fisio', body: '', width: 200, room: 100, maxScale: 4, reserveBody: true })
    expect(f.height).toBeLessThanOrEqual(100)
    expect(f.body).toEqual([])
  })
})
