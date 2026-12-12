/** A double-clicked tool stays on (locked) for several creations; a click on a block, Escape, Select or a second press leave it. */
import { beforeEach, describe, expect, it } from 'vitest'
import { palettesFor } from './toolbox/palettes'
import { uiStore } from './uiStore'

const SIMPLESPACE = 'SimpleSpaceDiagram'
const block = palettesFor(SIMPLESPACE).flatMap((g) => g.items).find((i) => i.id === 'simplespace-block')

describe('a locked tool', () => {
  beforeEach(() => uiStore.getState().setTool(null))

  it('a double click locks the tool, and a creation keeps it', () => {
    expect(block).toBeDefined()
    if (!block) return
    uiStore.getState().lockTool(block)
    expect(uiStore.getState().toolLocked).toBe(true)
    uiStore.getState().toolUsed()
    expect(uiStore.getState().tool).not.toBeNull()
    expect(uiStore.getState().toolLocked).toBe(true)
  })

  it('leaving with Select (or Escape) unlocks it', () => {
    if (!block) return
    uiStore.getState().lockTool(block)
    uiStore.getState().setTool(null)
    expect(uiStore.getState().tool).toBeNull()
    expect(uiStore.getState().toolLocked).toBe(false)
  })

  it('a second press on the same tool unlocks it', () => {
    if (!block) return
    uiStore.getState().lockTool(block)
    uiStore.getState().clickTool(block)
    expect(uiStore.getState().tool).toBeNull()
    expect(uiStore.getState().toolLocked).toBe(false)
  })

  it('a single click uses the tool once, then Select', () => {
    if (!block) return
    uiStore.getState().clickTool(block)
    expect(uiStore.getState().toolLocked).toBe(false)
    uiStore.getState().toolUsed()
    expect(uiStore.getState().tool).toBeNull()
  })
})
