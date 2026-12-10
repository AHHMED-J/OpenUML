/** Shell side of Simple Space: is one open, and moving between its levels. */
import { crumbsOf, isSimpleSpaceDiagram } from '../../diagram'
import type { Elem } from '../../model'
import { activeDiagram, projectStore, useProjectStore } from '../../store'

/** True while the diagram in the editor is a Simple Space: the window then shows its single sidebar. */
export function useSimpleSpaceActive(): boolean {
  return useProjectStore((s) => isSimpleSpaceDiagram(activeDiagram(s)))
}

/** The open Simple Space diagram, or null. */
export function useActiveSimpleSpace(): Elem | null {
  useProjectStore((s) => s.version)
  return useProjectStore((s) => {
    const d = activeDiagram(s)
    return isSimpleSpaceDiagram(d) ? d : null
  })
}

/**
 * Goes to a level of the open space (the breadcrumb, Back). The levels below it are closed, so only
 * the level on screen and the ones above it stay open.
 */
/**
 * Leaves the Simple Space for the full window (Model Explorer, Properties...): the last other
 * diagram that is open, else none (the explorer then opens any diagram, this space included).
 */
export function leaveSimpleSpace(): void {
  const store = projectStore.getState()
  const other = [...store.openDiagramIds].reverse().find((id) => {
    const d = store.repository.get(id)
    return !!d && !isSimpleSpaceDiagram(d)
  })
  store.setActiveDiagram(other ?? null)
}

export function goToLevel(target: Elem): void {
  const store = projectStore.getState()
  const current = activeDiagram(store)
  const deeper = current ? crumbsOf(current).slice(crumbsOf(target).length) : []
  store.openDiagram(target._id)
  for (const crumb of deeper) store.closeDiagram(crumb.diagram._id)
}
