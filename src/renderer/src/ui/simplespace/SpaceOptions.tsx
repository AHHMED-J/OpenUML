/**
 * What is selected, in the top bar of a Simple Space (next to the levels and the zoom): the picture,
 * corners, text size, colors and highlight of the selected blocks, the arrow and color of lines, and
 * "Open inside". Icons with tips, no labels, so the bar fits a narrow window. Nothing when nothing is
 * selected.
 */
import type React from 'react'
import { useRef, useState } from 'react'
import { setFields, setFieldsOfAll } from '../../commands'
import { MAX_SPACE_IMAGE_BYTES, blockTextSize, drawnTextSize, getTextMeasurer, isAutoTextSize, spaceImageOf, storedTextSize } from '../../diagram'
import { DEFAULT_FONT } from '../../diagram/core'
import { innerDiagramOf, isKindOf, type Elem, type Font, type NodeView, type View } from '../../model'
import { UiIcon, type UiIconName } from '../icons'
import { projectStore } from '../../store'
import { reportError } from '../app/commands'
import { ColorField } from '../properties/StyleEditor'
import { useSelectedViews } from '../properties/useSelection'
import { uiStore } from '../uiStore'
import { goToLevel } from './useSimpleSpace'
import { MARK_COLORS } from '../../diagram/simplespace/marks'
import { highlightSelection } from './highlightMode'

function run(action: () => void): void {
  try {
    action()
  } catch (err) {
    reportError(err)
  }
}

/** Choose (the picture icon) or remove (the small ×) the picture of a block, kept in the file so a space stays one file. */
function ImageField({ block }: { block: Elem }): React.JSX.Element {
  const has = spaceImageOf(block['image']) !== null
  const input = useRef<HTMLInputElement>(null)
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
  const label = has ? 'Change the picture' : 'Add a picture'
  return (
    <span className="space-group">
      <button type="button" className="icon-button" aria-label={label} data-tip={`${label} (PNG, JPEG, WebP or GIF)`} onClick={() => input.current?.click()}>
        <UiIcon name="image" />
      </button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(e) => {
          pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {has ? (
        <button type="button" className="icon-button space-small" aria-label="Remove the picture" data-tip="Remove the picture" onClick={() => set('')}>
          <UiIcon name="close" size={12} />
        </button>
      ) : null}
    </span>
  )
}

/** A color swatch with a small icon saying what it colors (the tip names it). */
function Swatch({ id, icon, label, value, mixed, onCommit }: { id: string; icon: UiIconName; label: string; value: string; mixed: boolean; onCommit: (c: string) => void }): React.JSX.Element {
  return (
    <span className="space-swatch" data-tip={label}>
      <UiIcon name={icon} size={13} />
      <ColorField id={id} label={label} swatchOnly value={value} mixed={mixed} onCommit={onCommit} />
    </span>
  )
}

function colorOf(views: readonly View[], field: string): { value: string; mixed: boolean } {
  const value = String(views[0]?.[field] ?? '')
  return { value, mixed: views.some((v) => String(v[field] ?? '') !== value) }
}

const round1 = (n: number): number => Math.round(n * 10) / 10

/**
 * The text size, with no label: a short number field. An automatic size (the text grows to fill the block) shows the
 * size it is drawn at, in grey italics; a size the user set shows in normal text, with a small icon that goes back to
 * the automatic size. Sizes are in the block's own units (a block made zoomed out shows the same numbers).
 */
function TextSizeField({ blocks }: { blocks: readonly View[] }): React.JSX.Element {
  const [draft, setDraft] = useState<string | null>(null)
  const auto = blocks.map((v) => isAutoTextSize(v))
  const allAuto = auto.every(Boolean)
  const sizes = blocks.map((v) => round1(allAuto ? drawnTextSize(v as NodeView, getTextMeasurer()) : blockTextSize(v)))
  const shown = sizes.every((s) => s === sizes[0]) && sizes[0] !== undefined ? String(sizes[0]) : ''
  const apply = (size: number): void =>
    run(() =>
      projectStore.getState().engine.transact('Change Font Size', (b) => {
        for (const v of blocks) b.set(v, 'font', { ...(v.font as Font), size: storedTextSize(v, size) } satisfies Font)
      })
    )
  const commit = (): void => {
    if (draft === null) return
    const size = Number(draft.replace(',', '.'))
    setDraft(null)
    if (draft.trim() !== '' && Number.isFinite(size) && size >= MIN_TEXT_SIZE && size <= MAX_TEXT_SIZE && String(round1(size)) !== shown) apply(round1(size))
  }
  // Tips are one short line: the bubble does not wrap.
  const tip = allAuto ? `Text size: automatic${shown ? ` (now ${shown})` : ''}. Type to fix it` : 'Text size. Type a size or use ↑ ↓'
  return (
    <span className="space-group">
      <input
        type="text"
        inputMode="decimal"
        className={`space-size${allAuto ? ' auto' : ''}`}
        value={draft ?? shown}
        placeholder="—"
        aria-label={allAuto ? `Text size, automatic${shown ? `, now ${shown}` : ''}` : 'Text size'}
        data-tip={tip}
        spellCheck={false}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setDraft(null)
          } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && shown !== '') {
            e.preventDefault()
            setDraft(null)
            apply(Math.min(MAX_TEXT_SIZE, Math.max(MIN_TEXT_SIZE, Math.round(Number(shown)) + (e.key === 'ArrowUp' ? 1 : -1))))
          }
        }}
      />
      {auto.some((a) => !a) ? (
        <button type="button" className="icon-button space-small" aria-label="Automatic text size" data-tip="Back to the automatic size" onClick={() => apply(DEFAULT_FONT.size)}>
          <UiIcon name="reset" size={12} />
        </button>
      ) : null}
    </span>
  )
}

const MIN_TEXT_SIZE = 4
const MAX_TEXT_SIZE = 200

function Look({ views }: { views: readonly View[] }): React.JSX.Element {
  const blocks = views.filter((v) => isKindOf(v.model, 'SimpleSpaceBlock'))
  const connections = views.filter((v) => isKindOf(v.model, 'SimpleSpaceConnection'))
  const engine = (): ReturnType<typeof projectStore.getState>['engine'] => projectStore.getState().engine
  const square = blocks.length > 0 && blocks.every((v) => v.model?.['square'] === true)
  const mixedCorners = !square && blocks.some((v) => v.model?.['square'] === true)
  const fill = colorOf(blocks, 'fillColor')
  const ink = colorOf(blocks, 'fontColor')
  const line = colorOf(connections, 'lineColor')
  const arrow = connections.length > 0 && connections.every((v) => v.model?.['showArrow'] !== false)
  const only = blocks.length === 1 && connections.length === 0 ? (blocks[0] as View) : null
  const inside = only?.model ? innerDiagramOf(only.model) : null
  // A picture on the canvas (bare) has no frame, text or colors of its own: only its picture (and the rest below).
  const bareOnly = blocks.length > 0 && connections.length === 0 && blocks.every((v) => v.model?.['bare'] === true)
  const cornersLabel = mixedCorners ? 'Corners: mixed, make them square' : square ? 'Square corners, make them rounded' : 'Rounded corners, make them square'
  return (
    <div className="space-look" role="group" aria-label="Look">
      {only?.model && (bareOnly || blocks.length > 0) ? <ImageField block={only.model} /> : null}
      {blocks.length > 0 && !bareOnly ? (
        <>
          <button
            type="button"
            className="icon-button"
            aria-label={cornersLabel}
            data-tip={cornersLabel}
            onClick={() =>
              run(() =>
                engine().transact('Change Corners', (b) => {
                  for (const v of blocks) if (v.model) b.set(v.model, 'square', !square)
                })
              )
            }
          >
            <UiIcon name={square ? 'corner-square' : 'corner-round'} />
          </button>
          <TextSizeField blocks={blocks} />
          <Swatch id="space-fill" icon="fill" label="Block color" value={fill.value} mixed={fill.mixed} onCommit={(c) => run(() => setFieldsOfAll(engine(), blocks, { fillColor: c }, 'Change Block Color'))} />
          <Swatch id="space-ink" icon="text-color" label="Text color" value={ink.value} mixed={ink.mixed} onCommit={(c) => run(() => setFieldsOfAll(engine(), blocks, { fontColor: c }, 'Change Text Color'))} />
          <HighlightPalette />
        </>
      ) : null}
      {connections.length > 0 ? (
        <>
          <button
            type="button"
            className={`icon-button${arrow ? ' pressed' : ''}`}
            aria-label="Arrow at the end"
            aria-pressed={arrow}
            data-tip={arrow ? 'Arrow at the end: on, click to remove it' : 'Arrow at the end: off, click to add it'}
            onClick={() =>
              run(() =>
                engine().transact('Change Arrow', (b) => {
                  for (const v of connections) if (v.model) b.set(v.model, 'showArrow', !arrow)
                })
              )
            }
          >
            <UiIcon name="arrow-end" />
          </button>
          <Swatch id="space-line" icon="line-color" label="Line color" value={line.value} mixed={line.mixed} onCommit={(c) => run(() => setFieldsOfAll(engine(), connections, { lineColor: c }, 'Change Line Color'))} />
        </>
      ) : null}
      {inside ? (
        <button type="button" className="icon-button" aria-label="Open inside" data-tip="Open inside (Tab)" onClick={() => goToLevel(inside)}>
          <UiIcon name="enter" />
        </button>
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
/** A swatch applies its color to the selection; while the highlighter mode is on, it also becomes the marker's color. */
function pickHighlight(color: string): void {
  if (uiStore.getState().markerColor) uiStore.getState().setMarkerColor(color)
  highlightSelection(color)
}

/** Names of the highlight colors, for their labels (same order as `MARK_COLORS`). */
const MARK_NAMES = ['yellow', 'green', 'blue', 'pink']

function HighlightPalette(): React.JSX.Element {
  const keepFocus = (e: React.MouseEvent): void => e.preventDefault()
  return (
    <span className="space-marks" role="group" aria-label="Highlight the selected text">
      <span className="space-marks-icon" aria-hidden="true">
        <UiIcon name="marker" size={13} />
      </span>
      {MARK_COLORS.map((c, i) => (
        <button key={c} type="button" className="space-mark" aria-label={`Highlight in ${MARK_NAMES[i] ?? c}`} data-tip={`Highlight the selected text in ${MARK_NAMES[i] ?? c}`} style={{ background: c }} onMouseDown={keepFocus} onClick={() => pickHighlight(c)} />
      ))}
      <button type="button" className="space-mark space-mark--clear" aria-label="Remove the highlight" data-tip="Remove the highlight from the selected text" onMouseDown={keepFocus} onClick={() => highlightSelection(null)}>
        <UiIcon name="close" size={10} />
      </button>
    </span>
  )
}
