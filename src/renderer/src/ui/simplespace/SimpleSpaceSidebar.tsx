/**
 * The one sidebar of a Simple Space: the tools, and the keys. The look of what is selected is in the top
 * bar (see `SpaceOptions`). Nothing else is shown (no Model Explorer, Properties or Documentation).
 */
import { useRef } from 'react'
import type React from 'react'
import { getActiveEditor } from '../../diagram/editor/activeEditor'
import { uiStore, sameTool, useUiStore } from '../uiStore'
import { UiIcon, ToolIcon } from '../icons'
import { palettesFor, SIMPLESPACE } from '../toolbox/palettes'
import { toolColor } from '../toolbox/toolColors'
import { leaveSimpleSpace } from './useSimpleSpace'
import { keyParts, SHORTCUT_GROUPS, SPACE_SHORTCUTS } from './shortcuts'
import { runCommand } from '../app/commands'
import { useSelectedViews } from '../properties/useSelection'
import { Cmd } from '../menus/commandIds'

/** Adds a picture from a file, in the middle of the view (as a pasted one is). */
function ImageTool(): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null)
  const pick = (file: File | undefined): void => {
    if (!file) return
    const editor = getActiveEditor()
    if (!editor || !editor.acceptsPictures()) return uiStore.getState().toast('Open a Simple Space to add a picture.')
    editor.pasteImage(file)
  }
  return (
    <>
      <button className="tool-item" title="Add a picture from a file, in the middle of the view" onClick={() => input.current?.click()}>
        <span className="tool-icon">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="9.5" r="1.8" />
            <path d="M4 18l5-5 4 4 2.5-2.5L20 18" />
          </svg>
        </span>
        <span className="tool-label">Image</span>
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
    </>
  )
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
              {active && locked ? (
                <span className="tool-lock" aria-label="Locked: click empty canvas to keep creating, click a block or Select to leave">
                  <UiIcon name="lock" />
                </span>
              ) : null}
            </button>
          )
        })}
        <ImageTool />
      </div>
    </section>
  )
}

/** The keys of a space, folded away until asked for. */
/** A key as pills: "Ctrl/Cmd+Enter" → [Ctrl/Cmd] + [Enter], "W A S D" → four pills, "Q / Esc" → [Q] / [Esc]. */
function Keys({ keys }: { keys: string }): React.JSX.Element {
  return (
    <>
      {keyParts(keys).map((part, i) =>
        part.kind === 'key' ? (
          <kbd key={i} className="space-kbd">
            {part.text}
          </kbd>
        ) : (
          <span key={i} className="space-kbd-sep">
            {part.text}
          </span>
        )
      )}
    </>
  )
}

/** The sheet of keys, in sections; each key in pills, its action beside it (or under it in a very narrow sidebar). */
function Shortcuts(): React.JSX.Element {
  return (
    <details className="space-section space-shortcuts">
      <summary className="space-heading">Shortcuts</summary>
      {SHORTCUT_GROUPS.map((group) => (
        <section key={group} className="space-keys" aria-label={group}>
          <h3 className="space-keys-title">{group}</h3>
          <dl>
            {SPACE_SHORTCUTS.filter((s) => s.group === group).map((s) => (
              <div key={`${s.context}:${s.keys}`}>
                <dt aria-label={s.keys}>
                  <Keys keys={s.keys} />
                </dt>
                <dd>{s.what}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </details>
  )
}

export function SimpleSpaceSidebar(): React.JSX.Element {
  // Subscribed to the selection, so the button follows it.
  const { views: selected } = useSelectedViews()
  return (
    <div className="space-sidebar">
      <Tools />
      <div className="space-zoom-block">
        <button className="button" title="Zoom to the zoom the selected block was made at, centered (Cmd+Alt+0)" disabled={selected.length === 0} onClick={() => runCommand(Cmd.viewZoomToSelection)}>
          Zoom to block
        </button>
      </div>
      <Shortcuts />
      <button className="button space-leave" onClick={leaveSimpleSpace} title="Back to the full window with every panel">
        All diagrams
      </button>
    </div>
  )
}
