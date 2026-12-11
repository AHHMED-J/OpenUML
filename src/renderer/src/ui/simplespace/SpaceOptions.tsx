/**
 * What is selected, in the top bar of a Simple Space (next to the levels and the zoom): the title and
 * text of one block, its picture, corners, text size, colors, arrow, and "Open inside". Nothing when
 * nothing is selected.
 */
import type React from 'react'
import { setFields, setFieldsOfAll } from '../../commands'
import { FONT_SIZES, MAX_SPACE_IMAGE_BYTES, spaceImageOf } from '../../diagram'
import { DEFAULT_FONT } from '../../diagram/core'
import { innerDiagramOf, isKindOf, type Elem, type Font, type View } from '../../model'
import { projectStore } from '../../store'
import { reportError } from '../app/commands'
import { ColorField } from '../properties/StyleEditor'
import { useSelectedViews } from '../properties/useSelection'
import { uiStore } from '../uiStore'
import { goToLevel } from './useSimpleSpace'
import { MARK_COLORS, parseMarks, serializeMarks, withMark, type MarkField } from '../../diagram/simplespace/marks'

function run(action: () => void): void {
  try {
    action()
  } catch (err) {
    reportError(err)
  }
}

/** Choose or remove the picture of a block (kept in the file, so a space stays one file). */
function ImageField({ block }: { block: Elem }): React.JSX.Element {
  const has = spaceImageOf(block['image']) !== null
  const set = (image: string): void => run(() => setFields(projectStore.getState().engine, block, { image }, image ? 'Set Image' : 'Remove Image'))
  const pick = (file: File | undefined): void => {
    if (!file) return
    if (file.size > MAX_SPACE_IMAGE_BYTES) return uiStore.getState().toast('That picture is too large (1.5 MB at most).')
    const reader = new FileReader()
    reader.onload = () => {
      const url = String(reader.result)
      if (spaceImageOf(url)) set(url)
      else uiStore.getState().toast('Use a PNG, JPEG, WebP or GIF picture.')
    }
    reader.readAsDataURL(file)
  }
  return (
    <div className="space-image">
      <label className="button">
        {has ? 'Change…' : 'Choose…'}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          hidden
          onChange={(e) => {
            pick(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      {has ? (
        <button className="button" onClick={() => set('')}>
          Remove
        </button>
      ) : null}
    </div>
  )
}

function Row({ id, label, children }: { id: string; label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="prop-row">
      <label className="prop-label" htmlFor={id}>
        {label}
      </label>
      <div className="prop-value">{children}</div>
    </div>
  )
}

function colorOf(views: readonly View[], field: string): { value: string; mixed: boolean } {
  const value = String(views[0]?.[field] ?? '')
  return { value, mixed: views.some((v) => String(v[field] ?? '') !== value) }
}

function Look({ views }: { views: readonly View[] }): React.JSX.Element {
  const blocks = views.filter((v) => isKindOf(v.model, 'SimpleSpaceBlock'))
  const connections = views.filter((v) => isKindOf(v.model, 'SimpleSpaceConnection'))
  const engine = (): ReturnType<typeof projectStore.getState>['engine'] => projectStore.getState().engine
  const sizes = blocks.map((v) => (v.font as Font | undefined)?.size ?? 13)
  const size = sizes.every((s) => s === sizes[0]) ? (sizes[0] ?? 13) : null
  const squares = blocks.map((v) => v.model?.['square'] === true)
  const fill = colorOf(blocks, 'fillColor')
  const ink = colorOf(blocks, 'fontColor')
  const line = colorOf(connections, 'lineColor')
  const arrows = connections.map((v) => v.model?.['showArrow'] !== false)
  const arrow = arrows.every((a) => a === arrows[0]) ? arrows[0] : null
  const only = blocks.length === 1 && connections.length === 0 ? (blocks[0] as View) : null
  const inside = only?.model ? innerDiagramOf(only.model) : null
  // A picture on the canvas (bare) has no frame, text or colors of its own: only its picture (and the rest below).
  const bareOnly = blocks.length > 0 && connections.length === 0 && blocks.every((v) => v.model?.['bare'] === true)
  return (
    <div className="prop-grid" role="group" aria-label="Look">
      {bareOnly && only?.model ? (
        <Row id="space-image" label="Picture">
          <ImageField block={only.model} />
        </Row>
      ) : null}
      {blocks.length > 0 && !bareOnly ? (
        <>
          {only?.model ? (
            <Row id="space-image" label="Picture">
              <ImageField block={only.model} />
            </Row>
          ) : null}
          <Row id="space-corners" label="Corners">
            <select
              id="space-corners"
              value={squares.every((q) => q === squares[0]) ? String(squares[0]) : ''}
              onChange={(e) =>
                run(() =>
                  engine().transact('Change Corners', (b) => {
                    for (const v of blocks) if (v.model) b.set(v.model, 'square', e.target.value === 'true')
                  })
                )
              }
            >
              {squares.every((q) => q === squares[0]) ? null : <option value="">—</option>}
              <option value="false">Rounded</option>
              <option value="true">Square</option>
            </select>
          </Row>
          <Row id="space-size" label="Text size">
            <select
              id="space-size"
              value={size === null ? '' : String(size)}
              onChange={(e) =>
                run(() =>
                  engine().transact('Change Font Size', (b) => {
                    for (const v of blocks) b.set(v, 'font', { ...(v.font as Font), size: Number(e.target.value) } satisfies Font)
                  })
                )
              }
            >
              {size === null ? <option value="">—</option> : null}
              {[...new Set([...FONT_SIZES, ...(size === null ? [] : [size])])].sort((a, b) => a - b).map((s) => (
                <option key={s} value={s}>
                  {/* The default size is the automatic one: the text grows to fill the block. */}
                  {s === DEFAULT_FONT.size ? `${s} (Auto)` : s}
                </option>
              ))}
            </select>
          </Row>
          <Row id="space-fill" label="Block color">
            <ColorField id="space-fill" label="Block color" swatchOnly value={fill.value} mixed={fill.mixed} onCommit={(c) => run(() => setFieldsOfAll(engine(), blocks, { fillColor: c }, 'Change Block Color'))} />
          </Row>
          <Row id="space-ink" label="Text color">
            <ColorField id="space-ink" label="Text color" swatchOnly value={ink.value} mixed={ink.mixed} onCommit={(c) => run(() => setFieldsOfAll(engine(), blocks, { fontColor: c }, 'Change Text Color'))} />
          </Row>
          <Row id="space-mark" label="Highlight">
            <HighlightPalette />
          </Row>
        </>
      ) : null}
      {connections.length > 0 ? (
        <>
          <Row id="space-arrow" label="Arrow">
            <input
              id="space-arrow"
              type="checkbox"
              checked={arrow === true}
              ref={(el) => {
                if (el) el.indeterminate = arrow === null
              }}
              onChange={(e) =>
                run(() =>
                  engine().transact('Change Arrow', (b) => {
                    for (const v of connections) if (v.model) b.set(v.model, 'showArrow', e.target.checked)
                  })
                )
              }
            />
          </Row>
          <Row id="space-line" label="Line color">
            <ColorField id="space-line" label="Line color" swatchOnly value={line.value} mixed={line.mixed} onCommit={(c) => run(() => setFieldsOfAll(engine(), connections, { lineColor: c }, 'Change Line Color'))} />
          </Row>
        </>
      ) : null}
      {inside ? (
        <div className="prop-row">
          <button className="button" onClick={() => goToLevel(inside)}>
            Open inside
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function SpaceOptions(): React.JSX.Element | null {
  const { views } = useSelectedViews()
  const known = views.filter((v) => isKindOf(v.model, 'SimpleSpaceBlock') || isKindOf(v.model, 'SimpleSpaceConnection'))
  if (known.length === 0) return null
  return (
    <div className="space-options" role="toolbar" aria-label="Selection">
      <Look views={known} />
    </div>
  )
}

/**
 * Highlights the text selected in the block's editor (the title or the paragraph being edited). The buttons keep the
 * focus in that editor, so its selection is still there when a color is picked; a "×" clears the highlight.
 */
function highlightSelection(color: string | null): void {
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

function HighlightPalette(): React.JSX.Element {
  const keepFocus = (e: React.MouseEvent): void => e.preventDefault()
  return (
    <span className="space-marks">
      {MARK_COLORS.map((c) => (
        <button key={c} type="button" className="space-mark" aria-label={`Highlight ${c}`} data-tip="Highlight the selected text" style={{ background: c }} onMouseDown={keepFocus} onClick={() => highlightSelection(c)} />
      ))}
      <button type="button" className="space-mark space-mark--clear" aria-label="Remove highlight" data-tip="Remove the highlight from the selected text" onMouseDown={keepFocus} onClick={() => highlightSelection(null)}>
        ×
      </button>
    </span>
  )
}
