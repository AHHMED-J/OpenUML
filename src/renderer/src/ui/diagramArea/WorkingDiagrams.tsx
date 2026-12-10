/** Working Diagrams: the list of open diagrams (bound to the same state as the tab strip). */
import { useEffect, useRef, type RefObject } from 'react'
import type React from 'react'
import { idef0DiagramLabel, isKindOf, simpleSpaceTitle, type Diagram } from '../../model'
import { projectStore, useProjectStore } from '../../store'
import { TypeIcon, UiIcon } from '../icons'
import { uiStore, useUiStore, type ToolbarMode } from '../uiStore'

/** Opens the context menu of a diagram tab or Working Diagrams row (close, close others, ...). */
export function openDiagramContextMenu(e: React.MouseEvent, diagramId: string): void {
  e.preventDefault()
  uiStore.getState().openContextMenu({ x: e.clientX, y: e.clientY, menu: 'working-diagrams', targetId: diagramId })
}

export function useOpenDiagrams(): { diagrams: Diagram[]; activeId: string | null } {
  useProjectStore((s) => s.version)
  const ids = useProjectStore((s) => s.openDiagramIds)
  const activeId = useProjectStore((s) => s.activeDiagramId)
  const repo = useProjectStore((s) => s.repository)
  const diagrams = ids.map((id) => repo.get(id)).filter((d): d is Diagram => isKindOf(d, 'Diagram'))
  return { diagrams, activeId }
}

/**
 * Whether the diagram tab row shows: always with a diagram open in Normal mode; in Compact mode only
 * with two or more (one diagram's name is then in the status bar and in Working Diagrams).
 */
export function showsTabRow(mode: ToolbarMode, openCount: number): boolean {
  return openCount > 1 || (openCount === 1 && mode === 'normal')
}

export function useTabRowShown(): boolean {
  const mode = useUiStore((s) => s.prefs.toolbarMode)
  const count = useProjectStore((s) => s.openDiagramIds.length)
  return showsTabRow(mode, count)
}

/** Keeps the active diagram's row visible in a scrolling list; attach the ref to the list. */
export function useActiveRowInView<E extends HTMLElement>(row: string, activeId: string | null): RefObject<E | null> {
  const list = useRef<E>(null)
  useEffect(() => {
    list.current?.querySelector(row)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [row, activeId])
  return list
}

export function diagramLabel(d: Diagram): string {
  const name = d.name || `(${d._type.replace(/^UML/, '')})`
  if (isKindOf(d, 'SimpleSpaceDiagram')) return simpleSpaceTitle(d)
  return isKindOf(d, 'IDEF0Diagram') ? idef0DiagramLabel(d, name) : name
}

/** Working Diagrams body (the panel chrome and header come from the dock). */
export function WorkingDiagrams(): React.JSX.Element {
  const { diagrams, activeId } = useOpenDiagrams()
  const list = useActiveRowInView<HTMLDivElement>('.list-row.selected', activeId)
  return (
    <div className="panel working-diagrams">
      <div className="list" ref={list} role="listbox" aria-label="Working diagrams">
        {diagrams.length === 0 ? <div className="empty-note">No open diagrams</div> : null}
        {diagrams.map((d) => (
          <div
            key={d._id}
            role="option"
            aria-selected={d._id === activeId}
            tabIndex={0}
            className={`list-row${d._id === activeId ? ' selected' : ''}`}
            onClick={() => projectStore.getState().setActiveDiagram(d._id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                projectStore.getState().setActiveDiagram(d._id)
              }
            }}
            onContextMenu={(e) => openDiagramContextMenu(e, d._id)}
          >
            <TypeIcon type={d._type} />
            <span className="list-label">{diagramLabel(d)}</span>
            <button
              className="icon-button row-close"
              aria-label={`Close ${diagramLabel(d)}`}
              data-tip="Close"
              onClick={(e) => {
                e.stopPropagation()
                projectStore.getState().closeDiagram(d._id)
              }}
            >
              <UiIcon name="close" size={12} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
