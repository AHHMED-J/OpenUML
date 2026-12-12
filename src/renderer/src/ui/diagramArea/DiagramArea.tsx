/** Center area: diagram tabs (hidden in Compact mode with one diagram open) plus the diagram editor of the active diagram. */
import { Component } from 'react'
import type React from 'react'
import { DiagramEditor } from '../../diagram'
import { projectStore, useProjectStore } from '../../store'
import { useCanvasMode } from '../canvasMode'
import { PanelBoundary } from '../components/PanelBoundary'
import { TypeIcon, UiIcon } from '../icons'
import { uiStore, useUiStore } from '../uiStore'
import { isAfterEnterGesture } from '../../diagram/editor/enterGesture'
import { SpaceCrumbs } from '../simplespace/SpaceCrumbs'
import { useSimpleSpaceActive } from '../simplespace/useSimpleSpace'
import { diagramLabel, openDiagramContextMenu, useActiveRowInView, useOpenDiagrams, useTabRowShown } from './WorkingDiagrams'

class EditorBoundary extends Component<{ children: React.ReactNode; resetKey: string }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidUpdate(prev: { resetKey: string }): void {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div className="canvas-message" role="alert">
          <strong>The diagram could not be displayed.</strong>
          <span>{this.state.error.message}</span>
          <button className="button" onClick={() => this.setState({ error: null })}>
            Try Again
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

function DiagramTabs(): React.JSX.Element | null {
  const { diagrams, activeId } = useOpenDiagrams()
  const tabs = useActiveRowInView<HTMLDivElement>('.tab.active', activeId)
  if (!useTabRowShown()) return null
  return (
    <div className="tabs" ref={tabs} role="tablist" aria-label="Open diagrams">
      {diagrams.map((d) => {
        const active = d._id === activeId
        return (
          <div
            key={d._id}
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={`tab${active ? ' active' : ''}`}
            title={diagramLabel(d)}
            onClick={() => projectStore.getState().setActiveDiagram(d._id)}
            onMouseDown={(e) => {
              if (e.button === 1) {
                e.preventDefault()
                projectStore.getState().closeDiagram(d._id)
              }
            }}
            onKeyDown={(e) => {
              const i = diagrams.indexOf(d)
              const next = e.key === 'ArrowRight' ? diagrams[i + 1] : e.key === 'ArrowLeft' ? diagrams[i - 1] : undefined
              if (next) {
                e.preventDefault()
                projectStore.getState().setActiveDiagram(next._id)
                requestAnimationFrame(() => (document.querySelector('.tab.active') as HTMLElement | null)?.focus())
              }
            }}
            onContextMenu={(e) => openDiagramContextMenu(e, d._id)}
          >
            <TypeIcon type={d._type} />
            <span className="tab-label">{diagramLabel(d)}</span>
            <button
              className="icon-button tab-close"
              aria-label={`Close ${diagramLabel(d)}`}
              data-tip="Close"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation()
                projectStore.getState().closeDiagram(d._id)
              }}
            >
              <UiIcon name="close" size={12} />
            </button>
          </div>
        )
      })}
    </div>
  )
}

/**
 * The canvas with no diagram on screen. A project without any diagram (a new one) offers Add
 * Diagram right there; the first-steps tip points at that button (data-guide).
 */
export function NoDiagram(): React.JSX.Element {
  const empty = useProjectStore((s) => s.repository.diagrams().length === 0)
  if (!empty) {
    return (
      <div className="canvas-message">
        <span>No diagram is open.</span>
        <span className="muted">Double-click a diagram in the Model Explorer (a Simple Space is in Working Diagrams), or use Model › Add Diagram.</span>
      </div>
    )
  }
  return (
    <div className="canvas-message canvas-empty">
      <strong className="canvas-empty-title">Add a diagram to get started</strong>
      <span className="muted">A class, use case, sequence, IDEF0 or any other diagram. It goes into the Model.</span>
      <button
        className="button primary"
        data-guide="add-diagram"
        aria-haspopup="menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          uiStore.getState().openContextMenu({ x: r.left, y: r.bottom + 4, menu: 'add-diagram' })
        }}
      >
        Add Diagram...
      </button>
    </div>
  )
}

export function DiagramArea(): React.JSX.Element {
  const { activeId } = useOpenDiagrams()
  const tool = useUiStore((s) => s.tool)
  const zoom = useUiStore((s) => (activeId ? (s.zoomByDiagram[activeId] ?? 1) : 1))
  const zoomChosen = useUiStore((s) => activeId !== null && activeId !== undefined && s.zoomByDiagram[activeId] !== undefined)
  const showGrid = useUiStore((s) => s.prefs.showGrid)
  const snapToGrid = useUiStore((s) => s.prefs.snapToGrid)
  const gridSize = useUiStore((s) => s.prefs.gridSize)
  const defaultFontSize = useUiStore((s) => s.prefs.defaultFontSize)
  const canvas = useCanvasMode()
  const simple = useSimpleSpaceActive()
  const reader = useUiStore((s) => s.spaceReader) && simple

  return (
    <main className="diagram-area" aria-label="Diagram">
      {simple ? (
        <PanelBoundary name="Levels">
          <SpaceCrumbs />
        </PanelBoundary>
      ) : (
        <PanelBoundary name="Diagram tabs">
          <DiagramTabs />
        </PanelBoundary>
      )}
      <div
        className="canvas-host"
        onContextMenu={(e) => {
          // The diagram editor may show its own menu (it then prevents the default).
          if (e.defaultPrevented || !activeId) return
          e.preventDefault()
          // The reader view has no editing menu; a Ctrl+click that entered a block is not a menu request.
          if (reader || isAfterEnterGesture()) return
          uiStore.getState().openContextMenu({ x: e.clientX, y: e.clientY, menu: 'canvas' })
        }}
      >
        {activeId ? (
          <EditorBoundary resetKey={activeId}>
            <DiagramEditor
              key={activeId}
              diagramId={activeId}
              tool={reader ? null : tool}
              readOnly={reader}
              doubleClickEnters={!simple || reader}
              onToolUsed={() => uiStore.getState().toolUsed()}
              onToolExit={() => uiStore.getState().setTool(null)}
              zoom={zoom}
              onZoomChange={(z) => uiStore.getState().setZoom(activeId, z)}
              // Zoomed far out the grid is only noise.
              showGrid={showGrid}
              snapToGrid={snapToGrid}
              gridSize={gridSize}
              defaultFontSize={defaultFontSize}
              canvas={canvas}
              fitOnOpen={!zoomChosen}
              onNotify={(message) => uiStore.getState().toast(message)}
            />
          </EditorBoundary>
        ) : (
          <NoDiagram />
        )}
      </div>
    </main>
  )
}
