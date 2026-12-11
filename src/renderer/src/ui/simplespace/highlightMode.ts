/**
 * Highlighting from the editor: applies a color to the selected text of the open title or paragraph, and the
 * highlighter mode, where the mouse cursor is a marker and text is highlighted as soon as the selection is released.
 */
import { projectStore } from '../../store'
import type { Elem } from '../../model'
import { parseMarks, serializeMarks, withMark, type MarkField } from '../../diagram/simplespace/marks'
import { uiStore } from '../uiStore'

/** Applies `color` (or removes the highlight with null) to the selected text of the focused title or paragraph. */
export function highlightSelection(color: string | null): void {
  const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null
  const field = el?.getAttribute('data-mark-field') as MarkField | null | undefined
  const id = el?.getAttribute('data-mark-element')
  const start = el?.selectionStart
  const end = el?.selectionEnd
  if (!el || !field || !id || start === null || start === undefined || end === null || end === undefined || end <= start) return
  const store = projectStore.getState()
  const model = store.repository.get(id) as Elem | undefined
  if (!model) return
  store.engine.transact(color ? 'Highlight Text' : 'Clear Highlight', (b) => {
    b.set(model, 'marks', serializeMarks(withMark(parseMarks(model['marks']), field, start, end, color)))
  })
}

/** A marker cursor drawn in `color`; the tip is the hotspot (bottom left of the 24 px icon). */
export function markerCursor(color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M3 21l1.5-5L16 4.5 19.5 8 9 18.5z" fill="${color}" stroke="#222" stroke-width="1.2" stroke-linejoin="round"/><path d="M14.5 6l3.5 3.5" stroke="#222" stroke-width="1.2"/></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 3 21, text`
}

function applyCursor(color: string | null): void {
  const root = document.documentElement
  if (color) {
    root.style.setProperty('--marker-cursor', markerCursor(color))
    root.classList.add('marker-mode')
  } else {
    root.classList.remove('marker-mode')
    root.style.removeProperty('--marker-cursor')
  }
}

let installed = false

/** Connects the highlighter mode once: the cursor follows the mode, a released selection is highlighted, Escape leaves. */
export function installHighlighterMode(): void {
  if (installed || typeof document === 'undefined') return
  installed = true
  uiStore.subscribe((s, prev) => {
    if (s.markerColor !== prev.markerColor) applyCursor(s.markerColor)
  })
  document.addEventListener('mouseup', () => {
    const color = uiStore.getState().markerColor
    if (!color) return
    highlightSelection(color)
  })
  // Capture phase on the window: Escape leaves the mode and goes no further, so an open text edit stays open.
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !uiStore.getState().markerColor) return
      e.stopPropagation()
      e.preventDefault()
      uiStore.getState().setMarkerColor(null)
    },
    true
  )
}
