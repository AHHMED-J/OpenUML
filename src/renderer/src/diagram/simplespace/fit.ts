/**
 * Fitting the text of a Simple Space block into it: lines are broken inside the block's width (a word
 * too long for a line is broken by its characters), the letters take the largest size that fits the
 * room (up to `maxScale` times their base size; smaller while the text is taller than the room), and when
 * even the smallest letters do not fit the last line ends with an ellipsis.
 */
import type { Font } from '../../model'
import { splitLines, wrapText, type TextMeasurer } from '../core'

/** The smallest the letters of a block get, as a share of their base size. */
export const FIT_MIN_SCALE = 0.4
/** Tries of the search for the largest size that fits (each halves the range). */
const FIT_TRIES = 14
const ELLIPSIS = '…'

export interface FitInput {
  readonly title: string
  readonly body: string
  /** The width the lines may take. */
  readonly width: number
  /** The height the text may take (Infinity: as tall as it is). */
  readonly room: number
  /** The title's font (bold) and the paragraph's font, at the base size (scale 1). */
  readonly titleFont: Font
  readonly bodyFont: Font
  readonly measurer: TextMeasurer
  /** The largest size the letters may take, as a share of the base size (1: no growing). */
  readonly maxScale?: number
  /** Keeps one line of room for the paragraph when it is empty (a title with an empty paragraph under it). */
  readonly reserveBody?: boolean
}

export interface FittedText {
  /** Share of the base size the letters have (1 = the base size). */
  readonly scale: number
  readonly title: readonly string[]
  readonly body: readonly string[]
  /** Fonts at this scale and the height of one line of each. */
  readonly titleFont: Font
  readonly bodyFont: Font
  readonly titleHeight: number
  readonly lineHeight: number
  /** Space between the title lines and the paragraph lines (0 when one of them is empty). */
  readonly gap: number
  /** The height the lines take. */
  readonly height: number
}

function scaled(font: Font, scale: number): Font {
  return { ...font, size: Math.round(font.size * scale * 100) / 100 }
}

/** Splits a line that is too wide into pieces by characters (for words with no spaces). */
function breakByCharacters(line: string, width: number, font: Font, measurer: TextMeasurer): string[] {
  const pieces: string[] = []
  let current = ''
  for (const ch of Array.from(line)) {
    const candidate = current + ch
    if (current !== '' && measurer.measure(candidate, font).width > width) {
      pieces.push(current)
      current = ch
    } else {
      current = candidate
    }
  }
  if (current !== '') pieces.push(current)
  return pieces
}

/** The lines of `text` inside `width`: wrapped at spaces, and broken by characters where a word does not fit. */
export function wrapFit(text: string, width: number, font: Font, measurer: TextMeasurer): string[] {
  if (text === '') return []
  const lines: string[] = []
  for (const paragraph of splitLines(text)) {
    for (const line of wrapText(paragraph, width, font, measurer)) {
      if (measurer.measure(line, font).width <= width) lines.push(line)
      else lines.push(...breakByCharacters(line, width, font, measurer))
    }
  }
  return lines
}

/** `line` with an ellipsis at its end, shortened until it fits `width`. */
export function ellipsize(line: string, width: number, font: Font, measurer: TextMeasurer): string {
  let kept = Array.from(line)
  while (kept.length > 0 && measurer.measure(kept.join('') + ELLIPSIS, font).width > width) kept = kept.slice(0, -1)
  return kept.join('').trimEnd() + ELLIPSIS
}

/** The space between a title and its paragraph: 40% of the paragraph's letter size, at least 2 units. */
function gapBetween(titleRows: number, bodyRows: number, bodyFont: Font): number {
  return titleRows > 0 && bodyRows > 0 ? Math.max(2, Math.round(bodyFont.size * 0.4)) : 0
}

function layoutAt(input: FitInput, scale: number): FittedText {
  const titleFont = scaled(input.titleFont, scale)
  const bodyFont = scaled(input.bodyFont, scale)
  const titleHeight = Math.max(1, input.measurer.measure('Ag', titleFont).height)
  const lineHeight = Math.max(1, input.measurer.measure('Ag', bodyFont).height)
  const title = wrapFit(input.title, input.width, titleFont, input.measurer)
  const body = wrapFit(input.body, input.width, bodyFont, input.measurer)
  const reserved = input.reserveBody && body.length === 0 ? lineHeight : 0
  const gap = gapBetween(title.length, body.length, bodyFont)
  return { scale, title, body, titleFont, bodyFont, titleHeight, lineHeight, gap, height: title.length * titleHeight + body.length * lineHeight + reserved + gap }
}

/**
 * The title and paragraph at the largest size that fits `room` (at most `maxScale` times the base size,
 * at least FIT_MIN_SCALE), cut with an ellipsis when even the smallest size does not fit. The search
 * assumes that a larger size is never shorter, which holds for wrapped text.
 */
export function fitText(input: FitInput): FittedText {
  const top = Math.max(FIT_MIN_SCALE, input.maxScale ?? 1)
  const largest = layoutAt(input, top)
  if (largest.height <= input.room) return largest
  let lo = FIT_MIN_SCALE
  let hi = top
  let fitting = layoutAt(input, lo)
  if (fitting.height > input.room) return cutToRoom(fitting, input)
  for (let n = 0; n < FIT_TRIES; n++) {
    const mid = (lo + hi) / 2
    const f = layoutAt(input, mid)
    if (f.height <= input.room) {
      lo = mid
      fitting = f
    } else {
      hi = mid
    }
  }
  return fitting
}

/** Keeps the lines that fit `room` and ends the last one with an ellipsis (the paragraph goes first). */
function cutToRoom(f: FittedText, input: FitInput): FittedText {
  const { measurer, width, room } = input
  let used = 0
  let cut = false
  const keep = (rows: readonly string[], h: number): string[] => {
    const kept: string[] = []
    for (const row of rows) {
      if (used + h > room) {
        cut = true
        break
      }
      kept.push(row)
      used += h
    }
    return kept
  }
  const title = keep(f.title, f.titleHeight)
  const body = cut ? [] : keep(f.body, f.lineHeight)
  if (!cut) return { ...f, title, body, height: used }
  // Something was cut: the last line that stays ends with an ellipsis (at least one line stays).
  const lastIsBody = body.length > 0
  const rows = lastIsBody ? body : title
  if (rows.length === 0) {
    const first = f.title.length > 0 ? f.title : f.body
    const fallback = first.length > 0 ? [ellipsize(first[0] ?? '', width, first === f.title ? f.titleFont : f.bodyFont, measurer)] : []
    return first === f.title ? { ...f, title: fallback, body: [], height: f.titleHeight } : { ...f, title: [], body: fallback, height: f.lineHeight }
  }
  rows[rows.length - 1] = ellipsize(rows[rows.length - 1] ?? '', width, lastIsBody ? f.bodyFont : f.titleFont, measurer)
  const gap = gapBetween(title.length, body.length, f.bodyFont)
  return { ...f, title, body, gap, height: title.length * f.titleHeight + body.length * f.lineHeight + gap }
}
