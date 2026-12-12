/**
 * Simple Space factories: a space (the top of a diagram, created with its diagram), blocks and the
 * connections between them. A block gets an empty inner diagram when it is created, so every block
 * can be entered; the diagram lives in the block's `ownedElements`. Called from `factories.ts`.
 */
import { isKindOf } from './metamodel'
import type { CreationPlan, DiagramPlan, EdgeRequest, Insertion, NodeRequest } from './factories'
import type { Bounds, Diagram, Elem, NodeView, Point, View } from './types'
import { buildGeneralEdgeView, centerOf, createElement, nextName } from './view-builders'
import { listField, ownedElementsOf } from './fields'

export type SimpleSpaceNodeKind = 'SimpleSpaceBlock' | 'SimpleSpaceSquareBlock' | 'SimpleSpaceNote'
export type SimpleSpaceEdgeKind = 'SimpleSpaceConnection' | 'SimpleSpaceArrow'

/** Fill of a new note (yellow, like a sticky note); the block color can change it later. */
export const SIMPLESPACE_NOTE_FILL = '#fff3a0'

/** Default size of a new block (diagram units). */
export const SIMPLESPACE_BLOCK_SIZE = [160, 90] as const

export const SIMPLESPACE_NODE_KINDS = {
  SimpleSpaceBlock: {
    modelType: 'SimpleSpaceBlock',
    viewType: 'SimpleSpaceBlockView',
    field: 'blocks',
    size: SIMPLESPACE_BLOCK_SIZE
  },
  SimpleSpaceSquareBlock: {
    modelType: 'SimpleSpaceBlock',
    modelInit: { square: true },
    viewType: 'SimpleSpaceBlockView',
    field: 'blocks',
    size: SIMPLESPACE_BLOCK_SIZE
  },
  SimpleSpaceNote: {
    modelType: 'SimpleSpaceBlock',
    modelInit: { note: true },
    viewType: 'SimpleSpaceBlockView',
    field: 'blocks',
    size: SIMPLESPACE_BLOCK_SIZE
  }
} as const

export const SIMPLESPACE_EDGE_KINDS = {
  // Both draw a SimpleSpaceConnection; they differ only in `showArrow`.
  SimpleSpaceConnection: { modelType: 'SimpleSpaceConnection', viewType: 'SimpleSpaceConnectionView', ownedBy: { field: 'connections' } },
  SimpleSpaceArrow: { modelType: 'SimpleSpaceConnection', viewType: 'SimpleSpaceConnectionView', ownedBy: { field: 'connections' } }
} as const

export function isSimpleSpaceNodeKind(kind: string): kind is SimpleSpaceNodeKind {
  return kind === 'SimpleSpaceBlock' || kind === 'SimpleSpaceSquareBlock' || kind === 'SimpleSpaceNote'
}

export function isSimpleSpaceEdgeKind(kind: string): kind is SimpleSpaceEdgeKind {
  return kind === 'SimpleSpaceConnection' || kind === 'SimpleSpaceArrow'
}

/** The space (top-level space or block) a diagram shows, or null. */
export function simpleSpaceOf(diagram: Elem): Elem | null {
  return isKindOf(diagram._parent, 'SimpleSpaceSpace') ? diagram._parent : null
}

/** The diagram showing the inside of a space or block (its `ownedElements`), or null. */
export function innerDiagramOf(space: Elem | null | undefined): Diagram | null {
  if (!space) return null
  return (listField(space, 'ownedElements').find((e) => isKindOf(e, 'SimpleSpaceDiagram')) as Diagram | undefined) ?? null
}

/** Diagrams from the top-level space down to `diagram` (for the breadcrumb). */
export function simpleSpacePath(diagram: Elem): Elem[] {
  const path: Elem[] = []
  let current: Elem | null = diagram
  while (current) {
    path.unshift(current)
    const space: Elem | null = simpleSpaceOf(current)
    const outer: Elem | null = space?._parent ?? null
    current = outer && isKindOf(outer, 'SimpleSpaceSpace') ? innerDiagramOf(outer) : null
  }
  return path
}

/** Name of the space or block a diagram shows (the breadcrumb label). */
export function simpleSpaceTitle(diagram: Elem): string {
  const block = simpleSpaceOf(diagram)
  const name = block?.['name']
  if (typeof name === 'string' && name.trim() !== '') return name
  // Without a title, the start of the paragraph names the block (never a made-up "Block N").
  const body = typeof block?.['body'] === 'string' ? (block['body'] as string).trim() : ''
  if (body !== '') return body.length > 40 ? `${body.slice(0, 40)}…` : body
  return 'Block'
}

function nest<T extends Elem>(parent: Elem, child: T): T {
  child._parent = parent
  ownedElementsOf(parent).push(child)
  return child
}

/** Plans a Simple Space under a project or package: a space with its (empty) diagram. */
export function planSimpleSpaceDiagram(owner: Elem, name?: string): DiagramPlan {
  const space = createElement('SimpleSpaceSpace', { name: name ?? nextName(ownedElementsOf(owner), 'Space ') })
  const diagram = createElement<Diagram>('SimpleSpaceDiagram', { name: space['name'] as string })
  nest(space, diagram)
  return { diagram, model: space, view: null, insertions: [{ owner, field: 'ownedElements', element: space }], refAdditions: [] }
}

/** Plans a block placed by its top-left corner in the space the diagram shows. */
export function planSimpleSpaceBlock(req: NodeRequest): CreationPlan {
  const space = simpleSpaceOf(req.diagram)
  if (!space) throw new Error('The diagram has no Simple Space')
  const bounds: Bounds = {
    left: Math.round(req.left),
    top: Math.round(req.top),
    width: Math.max(1, Math.round(req.width ?? SIMPLESPACE_BLOCK_SIZE[0])),
    height: Math.max(1, Math.round(req.height ?? SIMPLESPACE_BLOCK_SIZE[1]))
  }
  // A new block has no title until one is typed (its paragraph may come first): see `simpleSpaceTitle`.
  const name = req.name ?? ''
  const note = req.kind === 'SimpleSpaceNote'
  const model = createElement('SimpleSpaceBlock', { name, ...(req.kind === 'SimpleSpaceSquareBlock' ? { square: true } : {}), ...(note ? { note: true } : {}) })
  const inner = createElement<Diagram>('SimpleSpaceDiagram', { name })
  nest(model, inner)
  const view = createElement<NodeView>('SimpleSpaceBlockView', { model, ...bounds, ...(note ? { fillColor: SIMPLESPACE_NOTE_FILL } : {}) })
  const insertions: Insertion[] = [
    { owner: space, field: 'blocks', element: model },
    { owner: req.diagram, field: 'ownedViews', element: view }
  ]
  return { model, view, insertions, refAdditions: [] }
}

/** Whether a connection may join two blocks of one diagram. */
export function canConnectSimpleSpace(tail: View, head: View): boolean {
  const a = tail.model
  const b = head.model
  if (!a || !b || a === b || a._parent !== b._parent) return false
  // A branch: a line's end on another line (its tail), toward a block.
  if (isKindOf(a, 'SimpleSpaceConnection') && isKindOf(b, 'SimpleSpaceBlock')) return true
  return isKindOf(a, 'SimpleSpaceBlock') && isKindOf(b, 'SimpleSpaceBlock')
}

/** Plans a connection owned by the space of the diagram. */
export function planSimpleSpaceEdge(req: EdgeRequest): CreationPlan {
  const space = simpleSpaceOf(req.diagram)
  if (!space) throw new Error('The diagram has no Simple Space')
  const source = req.tail.model as Elem
  const target = req.head.model as Elem
  const model = createElement('SimpleSpaceConnection', { source, target, showArrow: req.kind === 'SimpleSpaceArrow' })
  const sc = centerOf(req.tail)
  const tc = centerOf(req.head)
  const points: Point[] = req.points ? [...req.points] : sc && tc ? [sc, tc] : []
  const view = buildGeneralEdgeView('SimpleSpaceConnectionView', { model, tail: req.tail, head: req.head, points })
  return {
    model,
    view,
    insertions: [
      { owner: space, field: 'connections', element: model },
      { owner: req.diagram, field: 'ownedViews', element: view }
    ],
    refAdditions: []
  }
}
