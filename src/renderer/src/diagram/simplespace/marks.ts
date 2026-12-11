/**
 * Text highlights of a Simple Space block: ranges of its title ("name") or paragraph ("body"), each with a
 * color. Stored as a JSON string on the block (`marks`); an older file has none and reads as no highlights.
 * Ranges are character indexes into the text as it was highlighted (an edit afterwards can move them).
 */

export type MarkField = 'name' | 'body'

export interface TextMark {
  readonly field: MarkField
  readonly start: number
  readonly end: number
  readonly color: string
}

/** The highlighter palette: yellow, green, blue, pink. */
export const MARK_COLORS: readonly string[] = ['#ffe066', '#9be7a0', '#8fd3ff', '#ffb3c6']

const FIELDS: readonly MarkField[] = ['name', 'body']

function validMark(v: unknown): v is TextMark {
  if (!v || typeof v !== 'object') return false
  const m = v as Record<string, unknown>
  return (
    FIELDS.includes(m['field'] as MarkField) &&
    typeof m['start'] === 'number' &&
    typeof m['end'] === 'number' &&
    Number.isInteger(m['start']) &&
    Number.isInteger(m['end']) &&
    (m['start'] as number) >= 0 &&
    (m['end'] as number) > (m['start'] as number) &&
    typeof m['color'] === 'string' &&
    /^#[0-9a-fA-F]{6}$/.test(m['color'] as string)
  )
}

/** The marks of a block's `marks` value; anything unreadable (or absent in an old file) reads as none. */
export function parseMarks(raw: unknown): TextMark[] {
  if (typeof raw !== 'string' || raw === '') return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(validMark).map((m) => ({ field: m.field, start: m.start, end: m.end, color: m.color })) : []
  } catch {
    return []
  }
}

/** The value stored on the block: '' when there are no marks. */
export function serializeMarks(marks: readonly TextMark[]): string {
  return marks.length === 0 ? '' : JSON.stringify(marks)
}

/**
 * Highlights `[start, end)` of `field` with `color`, replacing whatever was highlighted there before; a null color
 * clears that range. Other fields and other ranges are kept.
 */
export function withMark(marks: readonly TextMark[], field: MarkField, start: number, end: number, color: string | null): TextMark[] {
  if (end <= start) return [...marks]
  const kept: TextMark[] = []
  for (const m of marks) {
    if (m.field !== field || m.end <= start || m.start >= end) {
      kept.push(m)
      continue
    }
    // The part of an overlapping mark outside the new range stays highlighted with its own color.
    if (m.start < start) kept.push({ ...m, end: start })
    if (m.end > end) kept.push({ ...m, start: end })
  }
  if (color) kept.push({ field, start, end, color })
  return kept.sort((a, b) => (a.field === b.field ? a.start - b.start : a.field < b.field ? -1 : 1))
}

/** The highlights of one field, in text order. */
export function marksOf(marks: readonly TextMark[], field: MarkField): TextMark[] {
  return marks.filter((m) => m.field === field)
}
