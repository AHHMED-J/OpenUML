/**
 * Text typed in place on a view, before the edit is committed: the layout reads it, so the view grows
 * while the text is typed, and the letter size is frozen meanwhile (it does not change key by key).
 * Module state, kept per view; `endLiveText` clears it (on commit, cancel, or when the editor closes).
 */

const texts = new Map<string, Record<string, string>>()
const frozen = new Map<string, number>()

/** Sets one field's text (e.g. `name`, `body`) of a view being edited. */
export function setLiveText(viewId: string, field: string, text: string): void {
  texts.set(viewId, { ...texts.get(viewId), [field]: text })
}

/** The typed texts of a view being edited (by field), or undefined when it is not being edited. */
export function liveTextOf(viewId: string): Readonly<Record<string, string>> | undefined {
  return texts.get(viewId)
}

/** Freezes the letter size of a view being edited (its layout keeps this size while the text is typed). */
export function freezeTextSize(viewId: string, size: number): void {
  if (size > 0 && Number.isFinite(size)) frozen.set(viewId, size)
}

/** The letter size frozen for a view being edited, if any. */
export function frozenTextSize(viewId: string): number | undefined {
  return frozen.get(viewId)
}

/** Clears the typed texts and the frozen size of a view. */
export function endLiveText(viewId: string): void {
  texts.delete(viewId)
  frozen.delete(viewId)
}
