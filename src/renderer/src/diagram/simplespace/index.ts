/**
 * Simple Space notation: plain blocks with text, connections (with or without an arrow) and blocks
 * that hold a diagram of their own. Double-clicking the text of a block edits it; double-clicking the
 * rest of the block enters it (`openTarget` = the block's inner diagram, see `navigation.ts`).
 */
import { layoutOf, registerDiagramHooks } from '../editor/actions'
import { createBranch, freeAnchor, hangsOn, isLine, lineUnder, reconnectConnection, routeConnection } from './connections'
import { hitTestDiagram } from '../editor/hitTest'
import { isKindOf, type EdgeView, type Point, type View } from '../../model'
import { addPictureAt, setBlockPicture } from './picture'
import { buildEdgeLayout } from '../layout/edges'
import { registerEdgeNotation, registerNodeNotation } from '../render/registry'
import { layoutBlock, scaleOf } from './layout'
import { openTargetOf } from './navigation'
import { registerSimpleSpaceQuickEdit } from './quickEdit'
import { BlockNode, ConnectionLine } from './render'
import { adjustMarks, parseMarks, serializeMarks, type MarkField } from './marks'
import { SIMPLESPACE_TITLE_SYNTAX } from './quickEdit'

export * from './navigation'
export * from './flow'

export function registerSimpleSpaceNotations(): void {
  registerSimpleSpaceQuickEdit()
  registerDiagramHooks('SimpleSpaceDiagram', {
    // A new line from a line (a branch) or into a line: its tail hangs on the line, its head goes to the block.
    createEdge(env, layout, tool, tailId, headId, _press, release) {
      const repo = env.engine.repository
      const kind = tool.kind
      if (kind !== 'SimpleSpaceConnection' && kind !== 'SimpleSpaceArrow') return undefined
      const tail = tailId ? (repo.get(tailId) as View | undefined) : undefined
      // A branch started on a line and released on empty canvas is refused here (the default path would
      // otherwise start a free line from the line's own block).
      if (tail && isLine(tail)) {
        const head = headId ? (repo.get(headId) as View | undefined) : undefined
        return head && isKindOf(head.model, 'SimpleSpaceBlock') ? createBranch(env, tail as EdgeView, head, kind) : null
      }
      // From a block to a line: the branch hangs on that line, its head is the block.
      const line = !headId && tail && isKindOf(tail.model, 'SimpleSpaceBlock') ? lineUnder(layout, release) : null
      const lineView = line ? (repo.get(line) as View | undefined) : undefined
      return lineView && isLine(lineView) ? createBranch(env, lineView as EdgeView, tail as View, kind) : undefined
    },
    // A dropped line end lands on a block, or on a line (a branch of a T).
    pickReconnect(layout, p) {
      return hitTestDiagram(layout, p, { selected: new Set(), zoom: 1, nodesOnly: true })?.viewId ?? lineUnder(layout, p)
    },
    // A highlighted text follows its edit: the marks move with the characters typed or deleted around them.
    quickEditApplied(env, viewId, target, oldText, newText) {
      const field: MarkField | null = target.kind === 'field' && target.field === 'body' ? 'body' : target.kind === 'custom' && target.syntax === SIMPLESPACE_TITLE_SYNTAX ? 'name' : null
      const model = (env.engine.repository.get(viewId) as View | undefined)?.model
      if (!field || !model) return
      const moved = adjustMarks(parseMarks(model['marks']), field, oldText, newText)
      if (serializeMarks(moved) === serializeMarks(parseMarks(model['marks']))) return
      env.engine.transact('Move Highlights', (b) => b.set(model, 'marks', serializeMarks(moved)))
    },
    // Dragging a branch's end off every line and block frees it: it stays a line from where it was released.
    detachEnd(env, edgeId, end, at) {
      const edge = env.engine.repository.get(edgeId) as EdgeView | undefined
      if (!edge || end !== 'tail' || hangsOn(edge) === null) return false
      env.engine.transact('Detach Branch', (b) => b.set(edge, 'tailAnchor', freeAnchor(at)))
      return true
    },
    // Deleting a line frees the branches hanging on it: each stays a line from the point it starts at.
    deleteViews(env, views) {
      const gone = new Set(views.map((v) => v._id))
      const layout = layoutOf(env)
      const freed: Array<{ edge: EdgeView; start: Point }> = []
      for (const id of layout.edges.keys()) {
        const edge = env.engine.repository.get(id) as EdgeView | undefined
        const parent = edge ? hangsOn(edge) : null
        if (!edge || parent === null || !gone.has(parent) || gone.has(edge._id)) continue
        const start = layout.edges.get(id)?.points[0]
        if (start) freed.push({ edge, start })
      }
      if (freed.length > 0) env.engine.transact('Free Branches', (b) => freed.forEach(({ edge, start }) => b.set(edge, 'tailAnchor', freeAnchor(start))))
      return [...views]
    },
    infinite: true,
    arrowsNavigate: true,
    freeText: false,
    zoomLimits: { min: 0.001, max: 100 },
    growsWithText: true,
    reconnect: reconnectConnection,
    liveReconnect: true,
    addPicture: addPictureAt,
    setPicture: setBlockPicture
  })
  registerNodeNotation('SimpleSpaceBlockView', { layout: layoutBlock, Render: BlockNode, openTarget: openTargetOf })
  registerEdgeNotation('SimpleSpaceConnectionView', {
    Render: ConnectionLine,
    connectKind: 'SimpleSpaceConnection',
    layout(edge, ctx) {
      const arrow = edge.model?.['showArrow'] !== false
      return {
        ...buildEdgeLayout(edge, ctx, {
          dash: 'solid',
          tailEnd: { style: 'flat' },
          headEnd: { style: arrow ? 'solidArrow' : 'flat' },
          labels: [],
          routed: routeConnection(edge, ctx)
        }),
        nameless: true,
        data: { scale: scaleOf(edge) }
      }
    }
  })
}

