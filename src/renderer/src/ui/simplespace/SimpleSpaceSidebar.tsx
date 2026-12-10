/**
 * The one sidebar of a Simple Space: the tools on top, the look of what is selected below. Nothing
 * else is shown (no Model Explorer, Properties or Documentation), so a space stays easy to use.
 */
import { useEffect, useState } from 'react'
import type React from 'react'
import { setFields, setFieldsOfAll } from '../../commands'
import { FONT_SIZES, MAX_SPACE_IMAGE_BYTES, spaceImageOf } from '../../diagram'
import { innerDiagramOf, isKindOf, type Elem, type Font, type View } from '../../model'
import { projectStore } from '../../store'
import { reportError } from '../app/commands'
import { ToolIcon, UiIcon } from '../icons'
import { ColorField } from '../properties/StyleEditor'
import { useSelectedViews } from '../properties/useSelection'
import { palettesFor, SIMPLESPACE } from '../toolbox/palettes'
import { toolColor } from '../toolbox/toolColors'
import { sameTool, uiStore, useUiStore } from '../uiStore'
import { goToLevel, leaveSimpleSpace } from './useSimpleSpace'

function run(action: () => void): void {
  try {
    action()
  } catch (err) {
    reportError(err)
  }
}

function Tools(): React.JSX.Element {
  const tool = useUiStore((s) => s.tool)
  const locked = useUiStore((s) => s.toolLocked)
  const items = palettesFor(SIMPLESPACE).flatMap((g) => g.items)
  return (
    <section className="space-section" aria-label="Tools">
      <h2 className="space-heading">Tools</h2>
      <div className="space-tools" role="toolbar" aria-orientation="vertical">
        <button className={`tool-item${tool === null ? ' active' : ''}`} aria-pressed={tool === null} onClick={() => uiStore.getState().setTool(null)}>
          <span className="tool-icon">
            <UiIcon name="pointer" />
          </span>
          <span className="tool-label">Select</span>
        </button>
        {items.map((item) => {
          const active = tool !== null && sameTool(tool, item)
          return (
            <button
              key={item.id}
              className={`tool-item${active ? ' active' : ''}`}
              aria-pressed={active}
              title={active && !locked ? `${item.label} (click again to keep it)` : item.label}
              onClick={() => uiStore.getState().clickTool(item)}
              onDoubleClick={() => uiStore.getState().lockTool(item)}
            >
              <span className="tool-icon" style={{ color: `var(--tool-${toolColor(item.kind)})` }}>
                <ToolIcon kind={item.kind} />
              </span>
              <span className="tool-label">{item.label}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** One text of a block (`title` is its name, `body` its paragraph), applied on Enter or when the field loses focus. */
function TextField({ block, field, multiline }: { block: Elem; field: 'name' | 'body'; multiline: boolean }): React.JSX.Element {
  const value = String(block[field] ?? '')
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value, block._id])
  const commit = (): void => {
    if (text !== value) run(() => setFields(projectStore.getState().engine, block, { [field]: text }, field === 'name' ? 'Change Title' : 'Change Text'))
  }
  const onKeyDown = (e: React.KeyboardEvent): void => {
    // Enter applies; Shift+Enter is a new line in the paragraph.
    if (e.key === 'Enter' && !(multiline && e.shiftKey)) {
      e.preventDefault()
      commit()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      setText(value)
    }
  }
  const id = `space-${field}`
  return multiline ? (
    <textarea id={id} rows={4} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
  ) : (
    <input id={id} type="text" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={onKeyDown} />
  )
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
  return (
    <div className="prop-grid" role="group" aria-label="Look">
      {only?.model ? (
        <>
          <Row id="space-name" label="Title">
            <TextField block={only.model} field="name" multiline={false} />
          </Row>
          <Row id="space-body" label="Text">
            <TextField block={only.model} field="body" multiline />
          </Row>
        </>
      ) : null}
      {blocks.length > 0 ? (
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
                  {s}
                </option>
              ))}
            </select>
          </Row>
          <Row id="space-fill" label="Block color">
            <ColorField id="space-fill" label="Block color" value={fill.value} mixed={fill.mixed} onCommit={(c) => run(() => setFieldsOfAll(engine(), blocks, { fillColor: c }, 'Change Block Color'))} />
          </Row>
          <Row id="space-ink" label="Text color">
            <ColorField id="space-ink" label="Text color" value={ink.value} mixed={ink.mixed} onCommit={(c) => run(() => setFieldsOfAll(engine(), blocks, { fontColor: c }, 'Change Text Color'))} />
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
            <ColorField id="space-line" label="Line color" value={line.value} mixed={line.mixed} onCommit={(c) => run(() => setFieldsOfAll(engine(), connections, { lineColor: c }, 'Change Line Color'))} />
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

function Selected(): React.JSX.Element {
  const { views } = useSelectedViews()
  const known = views.filter((v) => isKindOf(v.model, 'SimpleSpaceBlock') || isKindOf(v.model, 'SimpleSpaceConnection'))
  return (
    <section className="space-section" aria-label="Selection">
      <h2 className="space-heading">Selected</h2>
      {known.length === 0 ? <div className="empty-note">Click a block or a line to change how it looks.</div> : <Look views={known} />}
    </section>
  )
}

const SHORTCUTS: ReadonlyArray<[string, string]> = [
  ['V', 'Select'],
  ['B / S', 'Rounded / square block'],
  ['L / A', 'Line / arrow'],
  ['Arrows', 'Go to the next block'],
  ['Ctrl+Enter', 'Open the block'],
  ['Ctrl+Up', 'Up one level'],
  ['Alt+arrows', 'Nudge the selection'],
  ['R', 'Reader view']
]

/** The keys of a space, folded away until asked for. */
function Shortcuts(): React.JSX.Element {
  return (
    <details className="space-section space-shortcuts">
      <summary className="space-heading">Shortcuts</summary>
      <dl>
        {SHORTCUTS.map(([keys, what]) => (
          <div key={keys}>
            <dt>{keys}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

export function SimpleSpaceSidebar(): React.JSX.Element {
  return (
    <div className="space-sidebar">
      <Tools />
      <Selected />
      <Shortcuts />
      <button className="button space-leave" onClick={leaveSimpleSpace} title="Back to the full window with every panel">
        All diagrams
      </button>
    </div>
  )
}
