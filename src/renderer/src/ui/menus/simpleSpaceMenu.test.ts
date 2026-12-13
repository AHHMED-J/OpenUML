import { describe, expect, it } from 'vitest'
import { createDiagram } from '../../commands'
import type { Elem } from '../../model'
import { ensureNotations } from '../../diagram/notations'
import { projectStore } from '../../store'
import { canvasContextMenu } from './appMenu'

/** The labels of the canvas context menu that show (a node is shown unless its `visible` says no). */
const shown = (): string[] => canvasContextMenu().filter((n) => !n.visible || n.visible()).map((n) => (typeof n.label === 'function' ? n.label() : (n.label ?? ''))).filter(Boolean)

describe('Simple Space context menu', () => {
  it('drops the items that make no sense there and keeps the rest', () => {
    ensureNotations()
    projectStore.getState().newProject()
    const { engine, repository } = projectStore.getState()
    const diagram = createDiagram(engine, 'SimpleSpaceDiagram', repository.project as Elem).diagram
    projectStore.getState().openDiagram(diagram?._id ?? '')
    const labels = shown()
    for (const gone of ['Add', 'Add Diagram', 'Delete from Model', 'Select in Explorer', 'Select in Diagram']) expect(labels).not.toContain(gone)
    for (const kept of ['Format', 'Cut', 'Copy', 'Paste', 'Select All', 'Delete']) expect(labels).toContain(kept)
  })
})
