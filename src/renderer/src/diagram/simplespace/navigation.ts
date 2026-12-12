/** Moving between the levels of a Simple Space: entering a block and going back out. */
import { innerDiagramOf, simpleSpaceOf, simpleSpacePath, simpleSpaceTitle, type Elem, type View } from '../../model'

/** Double-click target of a block view: the diagram inside the block. */
export function openTargetOf(view: View): Elem | null {
  return innerDiagramOf(view.model)
}

export interface Crumb {
  readonly diagram: Elem
  readonly title: string
}

/** The levels from the top-level space down to `diagram`, for the breadcrumb. */
export function crumbsOf(diagram: Elem): Crumb[] {
  return simpleSpacePath(diagram).map((d) => ({ diagram: d, title: simpleSpaceTitle(d) }))
}

/** The diagram one level up from `diagram`, or null at the top. */
export function parentDiagramOf(diagram: Elem): Elem | null {
  const path = simpleSpacePath(diagram)
  return path.length > 1 ? (path[path.length - 2] as Elem) : null
}

/** Whether `diagram` belongs to a Simple Space (the UI then shows the single sidebar). */
export function isSimpleSpaceDiagram(diagram: Elem | null | undefined): boolean {
  return !!diagram && diagram._type === 'SimpleSpaceDiagram' && simpleSpaceOf(diagram) !== null
}
