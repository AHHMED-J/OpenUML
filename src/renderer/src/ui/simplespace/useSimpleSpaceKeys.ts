/**
 * Keyboard of a Simple Space, active while one is open (and no text is being typed). Every key sits under
 * the LEFT hand: W/A/S/D walk from block to block, Tab opens the selected block, Shift+Tab goes up a level,
 * Q (or Esc) selects, E rounded block, F square block, T note, C line, X arrow, G adds a picture from a file,
 * R reader/editor, Alt+W/A/S/D nudge
 * the selection. The arrows, Ctrl/Cmd+Enter and Ctrl/Cmd+Up keep working as well. In the reader, Enter opens
 * and Backspace or Esc goes up.
 * Keys are read by physical position (`code`), so they hold with Alt held and with any keyboard layout.
 */
import { useEffect } from 'react'
import { flowTarget, parentSpaceOf, requestReveal, spaceTargetOf, type FlowDirection } from '../../diagram'
import { isKindOf, type View } from '../../model'
import { activeDiagram, projectStore } from '../../store'
import { palettesFor, SIMPLESPACE } from '../toolbox/palettes'
import { uiStore } from '../uiStore'
import { goToLevel } from './useSimpleSpace'
import { TOOL_KEYS } from './shortcuts'
import { openImagePicker } from './imagePicker'
const ARROWS: Record<string, FlowDirection> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down'
}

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
export function handleSpaceKey(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): boolean {
  const ui = uiStore.getState()
  const mod = e.ctrlKey || e.metaKey
  const reader = ui.spaceReader
  const dir = ARROWS[e.code]
  const store = projectStore.getState()
  const diagram = activeDiagram(store)
  const letter = e.code.startsWith('Key')
  if (dir && !e.altKey && !(mod && dir === 'up') && !(letter && mod)) {
    if (!diagram) return false
    const next = flowTarget(diagram, store.selectedViewIds[0] ?? null, dir)
    if (!next) return true
    store.select({ views: [next._id] })
    requestReveal(next._id)
    return true
  }
  if (mod && dir === 'up' && !letter) return goUp()
  if (e.key === 'Tab') return e.shiftKey ? goUp() : enterSelected()
  if (e.key === 'Enter' && (mod || reader)) return enterSelected()
  if (reader && (e.key === 'Backspace' || e.key === 'Escape')) {
    goUp()
    return true
  }
  // The reader changes nothing: Delete, Cut and Paste (global shortcuts) are swallowed.
  if (reader && (e.key === 'Delete' || (mod && ['KeyX', 'KeyV'].includes(e.code)))) return true
  if (mod || e.altKey) return false
  const key = e.code
  if (key === 'KeyR') {
    ui.setSpaceReader(!reader)
    return true
  }
  if (reader) return false
  if (e.key === 'Escape' || key === 'KeyQ') {
    if (ui.tool === null && e.key === 'Escape') return false
    ui.setTool(null)
    return true
  }
  const toolId = TOOL_KEYS[key]
  if (toolId === 'image') return openImagePicker()
  if (toolId && toolId !== 'select') {
    const item = palettesFor(SIMPLESPACE)
      .flatMap((g) => g.items)
      .find((i) => i.id === toolId)
    // Shift+key locks the tool, like a double-click on its button.
    if (item) {
      if (e.shiftKey) ui.lockTool(item)
      else ui.setTool(item)
    }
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
