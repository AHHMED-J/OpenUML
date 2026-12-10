/**
 * Simple Space notation: plain blocks with text, connections (with or without an arrow) and blocks
 * that hold a diagram of their own. Double-clicking the text of a block edits it; double-clicking the
 * rest of the block enters it (`openTarget` = the block's inner diagram, see `navigation.ts`).
 */
import { registerDiagramHooks } from '../editor/actions'
import { reconnectConnection, routeConnection } from './connections'
import { addPictureAt } from './picture'
import { buildEdgeLayout } from '../layout/edges'
import { registerEdgeNotation, registerNodeNotation } from '../render/registry'
import { layoutBlock, scaleOf } from './layout'
import { openTargetOf } from './navigation'
import { registerSimpleSpaceQuickEdit } from './quickEdit'
import { BlockNode, ConnectionLine } from './render'

export * from './navigation'
export * from './flow'

export function registerSimpleSpaceNotations(): void {
  registerSimpleSpaceQuickEdit()
  registerDiagramHooks('SimpleSpaceDiagram', {
    infinite: true,
    arrowsNavigate: true,
    freeText: false,
    zoomLimits: { min: 0.001, max: 100 },
    growsWithText: true,
    reconnect: reconnectConnection,
    liveReconnect: true,
    addPicture: addPictureAt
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

