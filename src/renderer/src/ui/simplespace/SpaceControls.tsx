/** Undo, redo and zoom for a Simple Space, at the right end of the level bar (the toolbar is hidden there). */
import type React from 'react'
import { useProjectStore } from '../../store'
import { registry, runCommand } from '../app/commands'
import { UiIcon, type UiIconName } from '../icons'
import { Cmd } from '../menus/commandIds'
import { uiStore, useUiStore } from '../uiStore'

function Button({ command, icon, label }: { command: string; icon: UiIconName; label: string }): React.JSX.Element {
  return (
    <button className="icon-button" data-tip={label} aria-label={label} disabled={!registry.isEnabled(command)} onClick={() => runCommand(command)}>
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
  return (
    <div className="space-controls" role="toolbar" aria-label="Undo and zoom">
      <button
        className={`space-mode${reader ? ' viewer' : ''}`}
        data-tip={reader ? 'Viewer: double-click enters a block; nothing can change. Click to edit (R)' : 'Editor: double-click edits text; Ctrl/Cmd+click enters a block. Click for viewer (R)'}
        aria-label={reader ? 'Viewer mode, switch to editor' : 'Editor mode, switch to viewer'}
        aria-pressed={reader}
        onClick={() => uiStore.getState().setSpaceReader(!reader)}
      >
        <UiIcon name="eye" />
        <span>{reader ? 'Viewer' : 'Editor'}</span>
      </button>
      {reader ? null : (
        <>
          <Button command={Cmd.editUndo} icon="undo" label="Undo" />
          <Button command={Cmd.editRedo} icon="redo" label="Redo" />
        </>
      )}
      <Button command={Cmd.viewZoomOut} icon="zoom-out" label="Zoom Out" />
      <span className="space-zoom" aria-label="Zoom">{percent}%</span>
      <Button command={Cmd.viewZoomIn} icon="zoom-in" label="Zoom In" />
      <Button command={Cmd.viewFitToWindow} icon="fit" label="Fit to Window" />
      <button
        className="icon-button"
        data-tip="Export"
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
