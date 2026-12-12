/** Moving between the levels of a Simple Space and leaving it for the full window. */
import { beforeEach, describe, expect, it } from 'vitest'
import { createDiagram, createNode } from '../../commands'
import { innerDiagramOf, type Diagram, type Elem, type View } from '../../model'
import { activeDiagram, projectStore } from '../../store'
import { openClassDiagramProject } from '../../store/testProject'
import { goToLevel, leaveSimpleSpace } from './useSimpleSpace'

function setup() {
  openClassDiagramProject()
  const store = projectStore.getState()
  const classDiagram = activeDiagram(store) as Diagram
  const top = createDiagram(store.engine, 'SimpleSpaceDiagram', store.repository.project as Elem).diagram
  store.openDiagram(top._id)
  const block = createNode(store.engine, { kind: 'SimpleSpaceBlock', diagram: top, left: 0, top: 0 }).view as View
  const inner = innerDiagramOf(block.model) as Diagram
  return { store, classDiagram, top, inner }
}

describe('Simple Space levels', () => {
  beforeEach(() => openClassDiagramProject())

  it('closes the levels below the one you go back to', () => {
    const { store, top, inner } = setup()
    store.openDiagram(inner._id)
    expect(projectStore.getState().openDiagramIds).toContain(inner._id)
    goToLevel(top)
    expect(projectStore.getState().activeDiagramId).toBe(top._id)
    expect(projectStore.getState().openDiagramIds).not.toContain(inner._id)
  })

  it('leaves for the last diagram of another kind that is open', () => {
    const { classDiagram, top } = setup()
    expect(projectStore.getState().activeDiagramId).toBe(top._id)
    leaveSimpleSpace()
    expect(projectStore.getState().activeDiagramId).toBe(classDiagram._id)
  })

  it('leaves for the empty window when only Simple Space diagrams are open', () => {
    const { store, classDiagram, top } = setup()
    store.closeDiagram(classDiagram._id)
    store.openDiagram(top._id)
    leaveSimpleSpace()
    expect(projectStore.getState().activeDiagramId).toBeNull()
  })
})
