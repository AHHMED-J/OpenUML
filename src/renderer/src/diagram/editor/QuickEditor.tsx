/**
 * Inline editor (quick edit, spec 02 §7.7): an HTML input (textarea for notes) positioned over
 * the edited label. Enter commits, Esc cancels, blur commits; Mod+Enter / Mod+Shift+Enter add an
 * attribute / operation; Up/Down move to the previous/next item.
 */
import { useEffect, useRef, useState } from 'react'
import type React from 'react'
import { cssFontFamily, isBold, isItalic, type Font, type Rect } from '../core'
import type { EditTarget } from '../layout/types'
import { useCanvasPalette } from '../render/canvasContext'
import { quickEditSyntaxHint } from './quickEditApply'
import { drawnRowsOf, inPlaceGeometry, type Box, type InPlaceGeometry } from './inPlaceCaret'
import { SIMPLESPACE_TITLE_SYNTAX } from '../simplespace/quickEdit'
import { QUICK_EDIT_HINTS } from './quickEditSyntax'
import { getActiveEditor } from './activeEditor'

export interface QuickEditState {
  readonly viewId: string
  readonly target: EditTarget
  readonly box: Rect
  readonly text: string
  readonly font: Font
  readonly multiline: boolean
  /** Draws no frame: the text is edited in place, centered, in this color. */
  readonly inPlace?: { readonly color: string; readonly background?: string }
  /** Enter confirms and opens the next region of the view (see `EditRegion.enterNext`). */
  readonly enterNext?: boolean
  /** Line height of the text as the layout draws it (see `EditRegion.lineHeight`). */
  readonly lineHeight?: number
  /** Where the caret starts (an offset in the text); without it the whole text is selected. */
  readonly caret?: number
}

export type QuickEditAction = 'commit' | 'add-item' | 'add-operation' | 'previous' | 'next'

export interface QuickEditorProps {
  readonly state: QuickEditState
  readonly zoom: number
  /** Applies the text; returns false when it does not parse (the editor then stays open). */
  readonly onCommit: (text: string, action: QuickEditAction) => boolean
  readonly onCancel: () => void
  /** Every change of the text (each key), before it is committed. */
  readonly onTextChange?: (text: string) => void
}

/** Text that is a picture's code (a data URL or an <img> tag), never worth pasting into a text field. */
const PICTURE_CODE = /^\s*(data:image\/|<img\b)/i

function hintFor(target: EditTarget): string {
  switch (target.kind) {
    case 'attribute':
    case 'typedName':
      return QUICK_EDIT_HINTS.attribute
    case 'operation':
      return QUICK_EDIT_HINTS.operation
    case 'name':
    case 'literal':
      return QUICK_EDIT_HINTS.name
    case 'custom':
      return quickEditSyntaxHint(target.syntax)
    default:
      return ''
  }
}

export function QuickEditor({ state, zoom, onCommit, onCancel, onTextChange }: QuickEditorProps): React.JSX.Element {
  const { editorText, editorField } = useCanvasPalette()
  const [text, setText] = useState(state.text)
  const [invalid, setInvalid] = useState(false)
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const done = useRef(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    if (state.caret !== undefined) el.setSelectionRange(state.caret, state.caret)
    else el.select()
    // Only when the editor opens: the caret then follows the typing.
  }, [])

  const finish = (action: QuickEditAction): void => {
    if (done.current) return
    // Mark done first: committing moves focus away, which fires blur synchronously.
    done.current = true
    if (!onCommit(text, action)) {
      done.current = false
      setInvalid(true)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    e.stopPropagation()
    const mod = e.metaKey || e.ctrlKey
    if (e.key === 'Escape') {
      e.preventDefault()
      // Text edited in place (Simple Space) is kept on Escape, like a click outside; elsewhere Escape cancels.
      if (state.inPlace) {
        finish('commit')
        return
      }
      done.current = true
      onCancel()
    } else if (e.key === 'Enter' && mod) {
      e.preventDefault()
      finish(e.shiftKey ? 'add-operation' : 'add-item')
    } else if (e.key === 'Enter' && state.inPlace && state.multiline) {
      // A paragraph edited in place: Enter and Shift+Enter are a line break. Only Escape or a click outside closes it.
    } else if (e.key === 'Enter' && !(state.multiline && e.shiftKey)) {
      e.preventDefault()
      finish(state.enterNext ? 'next' : 'commit')
    } else if (!state.multiline && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      finish(e.key === 'ArrowUp' ? 'previous' : 'next')
    }
  }

  const onBlur = (): void => {
    if (done.current) return
    done.current = true
    if (!onCommit(text, 'commit')) onCancel()
  }

  const font = state.font
  const inPlace = state.inPlace
  const width = inPlace ? state.box.width * zoom : Math.max(state.box.width * zoom, 120)
  // A field that takes highlights is drawn by the layout while it is edited (its text and highlights live there), so the
  // field itself only shows the caret and the selection: they stay in step with what is drawn, and nothing is covered.
  const drawnByLayout = inPlace !== undefined && Object.keys(markAttributes(state.target)).length > 0
  const geometry = useInPlaceGeometry(state.viewId, state.target, drawnByLayout, ref, (state.lineHeight ?? font.size) * zoom, state.box, zoom)
  const lineHeight = font.size * zoom
  const style: React.CSSProperties = {
    position: 'absolute',
    left: state.box.left * zoom,
    top: state.box.top * zoom,
    width,
    height: inPlace ? Math.max(state.box.height * zoom, lineHeight + 4) : state.multiline ? Math.max(state.box.height * zoom, lineHeight * 3) : lineHeight + 8,
    marginTop: inPlace || state.multiline ? 0 : (state.box.height * zoom - lineHeight - 8) / 2,
    boxSizing: 'border-box',
    padding: inPlace ? 0 : '2px 4px',
    fontFamily: cssFontFamily(font.face),
    fontSize: lineHeight,
    fontWeight: isBold(font) ? 'bold' : 'normal',
    fontStyle: isItalic(font) ? 'italic' : 'normal',
    color: inPlace ? (drawnByLayout ? 'transparent' : inPlace.color) : editorText,
    // Drawn by the layout: the native caret and selection are hidden, and the ones read from the drawn text are shown instead.
    caretColor: inPlace ? (drawnByLayout ? 'transparent' : inPlace.color) : undefined,
    // In place, the field takes the color behind the text so the text drawn underneath does not show through (it would read as a doubled shadow).
    background: inPlace ? (drawnByLayout ? 'transparent' : (inPlace.background ?? 'transparent')) : editorField,
    border: inPlace ? 'none' : `1px solid ${invalid ? '#e5484d' : '#4f99ff'}`,
    outline: 'none',
    borderRadius: 2,
    boxShadow: inPlace ? 'none' : '0 2px 8px rgba(0,0,0,0.25)',
    // In place, the lines are the drawn lines: the editor cannot be taller or shorter than its box (no scroll that hides the first line).
    ...(inPlace ? { textAlign: 'center' as const, overflow: 'hidden', lineHeight: `${(state.lineHeight ?? font.size) * zoom}px` } : {}),
    zIndex: 10,
    resize: 'none'
  }
  const common = {
    ref,
    value: text,
    style,
    spellCheck: false,
    title: invalid ? `Expected: ${hintFor(state.target)}` : hintFor(state.target),
    placeholder: hintFor(state.target),
    onKeyDown,
    onBlur,
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    // A copied picture is never pasted as text (its code would fill the field and freeze the editor): it goes into the block.
    onPaste: (e: React.ClipboardEvent) => {
      const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'))
      const text = e.clipboardData.getData('text/plain')
      if (!file && !PICTURE_CODE.test(text)) return
      e.preventDefault()
      const editor = getActiveEditor()
      if (file && editor?.acceptsPictures()) editor.pasteImage(file, true)
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setText(e.target.value)
      onTextChange?.(e.target.value)
      setInvalid(false)
    },
    className: `${inPlace ? 'ou-quick-edit ou-quick-edit--in-place' : 'ou-quick-edit'}${drawnByLayout ? ' ou-quick-edit--drawn' : ''}`,
    ...markAttributes(state.target)
  }
  const field = state.multiline ? <textarea {...common} /> : <input type="text" {...common} />
  if (!drawnByLayout || !geometry) return field
  return (
    <>
      {field}
      {geometry.selections.map((r, i) => (
        <div key={i} className="ou-quick-selection" style={{ position: 'absolute', left: r.left, top: r.top, width: r.width, height: r.height, zIndex: 11 }} />
      ))}
      <div className="ou-quick-caret" style={{ position: 'absolute', left: geometry.caret.left, top: geometry.caret.top, height: geometry.caret.height, zIndex: 12, background: inPlace?.color }} />
    </>
  )
}

/**
 * The caret and selection of a field edited in place, in the container's coordinates. They are read from the
 * drawn text on every frame while the field is open, so they follow each typed key and each layout change.
 */
function useInPlaceGeometry(
  viewId: string,
  target: EditTarget,
  enabled: boolean,
  ref: React.RefObject<HTMLInputElement & HTMLTextAreaElement | null>,
  lineHeight: number,
  box: Rect,
  zoom: number
): InPlaceGeometry | null {
  const [geometry, setGeometry] = useState<InPlaceGeometry | null>(null)
  const field = markAttributes(target)['data-mark-field'] as 'name' | 'body' | undefined
  useEffect(() => {
    if (!enabled || !field) return
    let frame = 0
    const tick = (): void => {
      const el = ref.current
      const container = el?.offsetParent instanceof HTMLElement ? el.offsetParent : el?.parentElement
      if (el && container) {
        const base = container.getBoundingClientRect()
        const r = el.getBoundingClientRect()
        const next = inPlaceGeometry({
          rows: drawnRowsOf(viewId, field),
          selectionStart: el.selectionStart ?? 0,
          selectionEnd: el.selectionEnd ?? 0,
          fallback: { left: r.left, top: r.top, width: r.width, height: r.height },
          lineHeight,
          origin: { left: base.left + container.clientLeft - container.scrollLeft, top: base.top + container.clientTop - container.scrollTop }
        })
        setGeometry((prev) => (sameGeometry(prev, next) ? prev : next))
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [enabled, field, viewId, ref, lineHeight, box, zoom])
  return enabled ? geometry : null
}

function sameGeometry(a: InPlaceGeometry | null, b: InPlaceGeometry): boolean {
  if (!a) return false
  const same = (x: Box, y: Box) =>
    Math.abs(x.left - y.left) < 0.05 && Math.abs(x.top - y.top) < 0.05 && Math.abs(x.width - y.width) < 0.05 && Math.abs(x.height - y.height) < 0.05
  if (!same(a.caret, b.caret)) return false
  if (a.selections.length !== b.selections.length) return false
  return a.selections.every((r, i) => same(r, b.selections[i]!))
}

/**
 * Where a highlight lands when the text is selected in this editor: a Simple Space title ("name") or paragraph ("body").
 * The highlight bar reads these attributes from the focused input.
 */
function markAttributes(target: EditTarget): Record<string, string> {
  if (target.kind === 'field' && target.field === 'body') return { 'data-mark-field': 'body', 'data-mark-element': target.elementId }
  if (target.kind === 'custom' && target.syntax === SIMPLESPACE_TITLE_SYNTAX) return { 'data-mark-field': 'name', 'data-mark-element': target.elementId }
  return {}
}
