/** The keyboard of a Simple Space: tools, walking between blocks, opening and leaving a block, the reader. */
import { beforeEach, describe, expect, it } from 'vitest'
import { createDiagram, createEdge, createNode } from '../../commands'
import { flowTarget } from '../../diagram'
import { innerDiagramOf, type Diagram, type Elem, type NodeView, type View } from '../../model'
import { projectStore } from '../../store'
import { openClassDiagramProject } from '../../store/testProject'
import { uiStore } from '../uiStore'
import { handleSpaceKey } from './useSimpleSpaceKeys'
import { setImagePicker } from './imagePicker'

// A one-letter name is a letter key, read by position (`KeyX`); anything else is both key and code.
const key = (k: string, extra: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => handleSpaceKey({ key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra })

function setup() {
  openClassDiagramProject()
  uiStore.getState().setSpaceReader(false)
  uiStore.getState().setTool(null)
  const store = projectStore.getState()
  const top = createDiagram(store.engine, 'SimpleSpaceDiagram', store.repository.project as Elem).diagram as Diagram
  store.openDiagram(top._id)
  const block = (left: number, topPx: number): NodeView => createNode(store.engine, { kind: 'SimpleSpaceBlock', diagram: top, left, top: topPx }).view as NodeView
  return { store, top, block }
}

describe('walking between blocks', () => {
  it('goes to the connected block in the direction of the key, whichever way the arrow points', () => {
    const { store, top, block } = setup()
    const a = block(0, 0)
    const right = block(400, 0)
    const below = block(0, 300)
    const far = block(200, 0) // closer to a, but not connected
    createEdge(store.engine, { kind: 'SimpleSpaceArrow', diagram: top, tail: right, head: a })
    expect(flowTarget(top, a._id, 'right')).toBe(right)
    expect(flowTarget(top, a._id, 'down')).toBe(below)
    expect(flowTarget(top, right._id, 'left')).toBe(a)
    expect(far).toBeDefined()
  })

  it('falls back to the nearest block that way, and stays put when there is none', () => {
    const { top, block } = setup()
    const a = block(0, 0)
    const b = block(300, 20)
    expect(flowTarget(top, a._id, 'right')).toBe(b)
    expect(flowTarget(top, a._id, 'up')).toBeNull()
    expect(flowTarget(top, a._id, 'left')).toBeNull()
  })

  it('starts from the top left block when nothing is selected', () => {
    const { top, block } = setup()
    block(500, 300)
    const first = block(10, 0)
    expect(flowTarget(top, null, 'down')).toBe(first)
  })

  it('the arrow keys select the next block', () => {
    const { store, block } = setup()
    const a = block(0, 0)
    const b = block(300, 0)
    store.select({ views: [a._id] })
    expect(key('ArrowRight')).toBe(true)
    expect(projectStore.getState().selectedViewIds).toEqual([b._id])
  })
})

describe('opening and leaving blocks', () => {
  beforeEach(() => openClassDiagramProject())

  it('Ctrl+Enter opens the selected block and Ctrl+Up goes back up', () => {
    const { store, top, block } = setup()
    const a = block(0, 0)
    store.select({ views: [a._id] })
    expect(key('Enter', { ctrlKey: true })).toBe(true)
    const inner = innerDiagramOf((a as View).model) as Diagram
    expect(projectStore.getState().activeDiagramId).toBe(inner._id)
    expect(key('ArrowUp', { ctrlKey: true })).toBe(true)
    expect(projectStore.getState().activeDiagramId).toBe(top._id)
  })

  it('does nothing to open when no block is selected, or to go up from the top', () => {
    const { store } = setup()
    store.select({ views: [] })
    expect(key('Enter', { ctrlKey: true })).toBe(false)
    expect(key('ArrowUp', { ctrlKey: true })).toBe(false)
  })
})

describe('tools and the reader', () => {
  beforeEach(() => openClassDiagramProject())

  it('left-hand letters pick the tools and Q or Esc goes back to Select', () => {
    setup()
    key('e')
    expect(uiStore.getState().tool?.kind).toBe('SimpleSpaceBlock')
    key('f')
    expect(uiStore.getState().tool?.kind).toBe('SimpleSpaceSquareBlock')
    key('x')
    expect(uiStore.getState().tool?.kind).toBe('SimpleSpaceArrow')
    key('c')
    expect(uiStore.getState().tool?.kind).toBe('SimpleSpaceConnection')
    key('Escape')
    expect(uiStore.getState().tool).toBeNull()
    key('e')
    key('q')
    expect(uiStore.getState().tool).toBeNull()
  })

  it('T picks the note, Shift+T keeps it, and G opens the picture picker of the Tools panel', () => {
    setup()
    key('t')
    expect(uiStore.getState().tool?.kind).toBe('SimpleSpaceNote')
    key('t', { shiftKey: true })
    expect(uiStore.getState().toolLocked).toBe(true)
    key('q')
    // G does nothing without a Tools panel to pick from, and opens its picker when there is one.
    expect(key('g')).toBe(false)
    let opened = 0
    setImagePicker(() => opened++)
    expect(key('g')).toBe(true)
    expect(opened).toBe(1)
    setImagePicker(null)
  })

  it('W/A/S/D walk between blocks, Tab opens a block and Shift+Tab goes up', () => {
    const { store, top, block } = setup()
    const a = block(0, 0)
    const b = block(300, 0)
    store.select({ views: [a._id] })
    expect(key('d')).toBe(true)
    expect(projectStore.getState().selectedViewIds).toEqual([b._id])
    expect(key('a')).toBe(true)
    expect(projectStore.getState().selectedViewIds).toEqual([a._id])
    expect(key('Tab')).toBe(true)
    expect(projectStore.getState().activeDiagramId).not.toBe(top._id)
    expect(key('Tab', { shiftKey: true })).toBe(true)
    expect(projectStore.getState().activeDiagramId).toBe(top._id)
  })

  it('R switches to the reader, which drops the tool and ignores the tool letters; Enter opens, Backspace goes up', () => {
    const { store, top, block } = setup()
    const a = block(0, 0)
    key('e')
    key('r')
    expect(uiStore.getState().spaceReader).toBe(true)
    expect(uiStore.getState().tool).toBeNull()
    key('e')
    expect(uiStore.getState().tool).toBeNull()
    store.select({ views: [a._id] })
    expect(key('Enter')).toBe(true)
    expect(projectStore.getState().activeDiagramId).not.toBe(top._id)
    expect(key('Backspace')).toBe(true)
    expect(projectStore.getState().activeDiagramId).toBe(top._id)
    key('r')
    expect(uiStore.getState().spaceReader).toBe(false)
  })

  it('leaves Ctrl and Alt combinations alone', () => {
    setup()
    expect(key('e', { ctrlKey: true })).toBe(false)
    expect(key('e', { altKey: true })).toBe(false)
    expect(key('s', { metaKey: true })).toBe(false) // Cmd+S saves, it does not walk down
    expect(key('d', { ctrlKey: true })).toBe(false)
  })
})
