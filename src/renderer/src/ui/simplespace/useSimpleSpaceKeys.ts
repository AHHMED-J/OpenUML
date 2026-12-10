/**
 * Keyboard of a Simple Space, active while one is open (and no text is being typed):
 * V select, B rounded block, S square block, L line, A arrow, R reader/editor, Esc back to Select;
 * the arrows walk from block to block, Ctrl/Cmd+Enter (Enter in the reader) opens the selected block, and
 * Ctrl/Cmd+Up (Backspace or Esc in the reader) goes up a level. Alt+arrow still nudges the selection.
 */
import { useEffect } from 'react'
import { flowTarget, parentSpaceOf, requestReveal, spaceTargetOf, type FlowDirection } from '../../diagram'
import { isKindOf, type View } from '../../model'
import { activeDiagram, projectStore } from '../../store'
import { palettesFor, SIMPLESPACE } from '../toolbox/palettes'
import { uiStore } from '../uiStore'
import { goToLevel } from './useSimpleSpace'

const TOOL_KEYS: Record<string, string> = { b: 'simplespace-block', s: 'simplespace-square', l: 'simplespace-connection', a: 'simplespace-arrow' }
const ARROWS: Record<string, FlowDirection> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

/** Opens the block selected in the open diagram; returns false when none is. */
function enterSelected(): boolean {
  const store = projectStore.getState()
  const view = store.repository.get(store.selectedViewIds[0] ?? '') as View | undefined
  const target = view && isKindOf(view, 'NodeView') ? spaceTargetOf(view) : null
  if (!target || !isKindOf(target, 'Diagram')) return false
  store.openDiagram(target._id)
  return true
}

function goUp(): boolean {
  const current = activeDiagram(projectStore.getState())
  const parent = current ? parentSpaceOf(current) : null
  if (!parent) return false
  goToLevel(parent)
  return true
}

/** Handles one key press; returns true when it was used. */
export function handleSpaceKey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): boolean {
  const ui = uiStore.getState()
  const mod = e.ctrlKey || e.metaKey
  const reader = ui.spaceReader
  const dir = ARROWS[e.key]
  const store = projectStore.getState()
  const diagram = activeDiagram(store)
  if (dir && !e.altKey && !(mod && dir === 'up')) {
    if (!diagram) return false
    const next = flowTarget(diagram, store.selectedViewIds[0] ?? null, dir)
    if (!next) return true
    store.select({ views: [next._id] })
    requestReveal(next._id)
    return true
  }
  if (mod && dir === 'up') return goUp()
  if (e.key === 'Enter' && (mod || reader)) return enterSelected()
  if (reader && (e.key === 'Backspace' || e.key === 'Escape')) {
    goUp()
    return true
  }
  // The reader changes nothing: Delete, Cut and Paste (global shortcuts) are swallowed.
  if (reader && (e.key === 'Delete' || (mod && ['x', 'v'].includes(e.key.toLowerCase())))) return true
  if (mod || e.altKey) return false
  const key = e.key.toLowerCase()
  if (key === 'r') {
    ui.setSpaceReader(!reader)
    return true
  }
  if (reader) return false
  if (e.key === 'Escape' || key === 'v') {
    if (ui.tool === null && e.key === 'Escape') return false
    ui.setTool(null)
    return true
  }
  const toolId = TOOL_KEYS[key]
  if (toolId) {
    const item = palettesFor(SIMPLESPACE)
      .flatMap((g) => g.items)
      .find((i) => i.id === toolId)
    if (item) ui.setTool(item)
    return true
  }
  return false
}

export function useSimpleSpaceKeys(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const ui = uiStore.getState()
      if (e.defaultPrevented || typing(e.target) || e.isComposing || ui.modal || ui.contextMenu) return
      if (handleSpaceKey(e)) {
        e.preventDefault()
        // Before the app's own shortcuts (Backspace is Delete there) and the canvas.
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])
}
