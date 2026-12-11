/** Undo, redo and zoom for a Simple Space, at the right end of the level bar (the toolbar is hidden there). */
import type React from 'react'
import { useEffect } from 'react'
import { useProjectStore } from '../../store'
import { platform } from '../app/bridge'
import { keystrokeFor, registry, runCommand } from '../app/commands'
import { UiIcon, type UiIconName } from '../icons'
import { displayKeystroke } from '../keymap'
import { Cmd } from '../menus/commandIds'
import { uiStore, useUiStore } from '../uiStore'
import { installHighlighterMode } from './highlightMode'
import { MARK_COLORS } from '../../diagram/simplespace/marks'

/** A command's button: its icon, its name and shortcut in the tip. */
function Button({ command, icon, label }: { command: string; icon: UiIconName; label: string }): React.JSX.Element {
  // Re-render when shortcuts change: the tip shows the current one.
  useUiStore((s) => s.keybindings)
  const key = keystrokeFor(command)
  return (
    <button className="icon-button" data-tip={key ? `${label} (${displayKeystroke(key, platform)})` : label} aria-label={label} disabled={!registry.isEnabled(command)} onClick={() => runCommand(command)}>
      <UiIcon name={icon} />
    </button>
  )
}

export function SpaceControls(): React.JSX.Element {
  // Re-render when what the buttons depend on changes.
  useProjectStore((s) => s.canUndo)
  useProjectStore((s) => s.canRedo)
  const activeId = useProjectStore((s) => s.activeDiagramId)
  const percent = useUiStore((s) => percentText((activeId ? (s.zoomByDiagram[activeId] ?? 1) : 1) * 100))
  const reader = useUiStore((s) => s.spaceReader)
  const marker = useUiStore((s) => s.markerColor)
  useEffect(() => installHighlighterMode(), [])
  return (
    <div className="space-controls" role="toolbar" aria-label="Undo and zoom">
      {/* The mode is its icon: a pencil while editing, an eye while viewing; the tip names it. */}
      <button
        className={`icon-button space-mode${reader ? ' viewer' : ''}`}
        data-tip={reader ? 'Viewer: nothing changes. Click to edit (R)' : 'Editor. Click for the viewer (R)'}
        aria-label={reader ? 'Viewer mode, switch to editor' : 'Editor mode, switch to viewer'}
        aria-pressed={reader}
        onClick={() => uiStore.getState().setSpaceReader(!reader)}
      >
        <UiIcon name={reader ? 'eye' : 'pencil'} />
      </button>
      {reader ? null : (
        <>
          <Button command={Cmd.editUndo} icon="undo" label="Undo" />
          <Button command={Cmd.editRedo} icon="redo" label="Redo" />
          <button
            className={`icon-button space-marker${marker ? ' on' : ''}`}
            data-tip={marker ? 'Highlighter on. Click or Escape to stop' : 'Highlighter: select text to highlight it'}
            aria-label={marker ? 'Highlighter on, stop' : 'Highlighter'}
            aria-pressed={marker !== null}
            // Keeps the focus where it is: a text being edited stays open while the highlighter is on.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => uiStore.getState().setMarkerColor(marker ? null : MARK_COLORS[0] ?? '#ffe066')}
          >
            {/* The highlighter, its band of ink in the marker's color while it is on. */}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9.5 1.5l4 4-5 5-4-4zM4.5 6.5L3 10l1 1 2 .5 2.5-1" />
              <path d="M2 14.2h12" strokeWidth={2.2} stroke={marker ?? 'currentColor'} />
            </svg>
          </button>
        </>
      )}
      <Button command={Cmd.viewZoomOut} icon="zoom-out" label="Zoom Out" />
      <span className="space-zoom" aria-label="Zoom">{percent}%</span>
      <Button command={Cmd.viewZoomIn} icon="zoom-in" label="Zoom In" />
      <Button command={Cmd.viewFitToWindow} icon="fit" label="Fit to Window" />
      <button
        className="icon-button"
        data-tip="Export (PNG or PDF)"
        aria-label="Export"
        aria-haspopup="menu"
        disabled={!registry.isEnabled(Cmd.fileExportPng)}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          uiStore.getState().openContextMenu({ x: r.right - 160, y: r.bottom + 2, menu: 'export' })
        }}
      >
        <UiIcon name="export" />
      </button>
    </div>
  )
}

/** 250 → "250", 5.5 → "5.5", 0.12 → "0.12": whole percents from 10, then enough decimals to tell the zoom apart. */
export function percentText(percent: number): string {
  if (percent >= 10) return String(Math.round(percent))
  return String(Number(percent.toPrecision(2)))
}
