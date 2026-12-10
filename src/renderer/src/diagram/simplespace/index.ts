/**
 * Simple Space notation: plain blocks with text, connections (with or without an arrow) and blocks
 * that hold a diagram of their own. Double-clicking the text of a block edits it; double-clicking the
 * rest of the block enters it (`openTarget` = the block's inner diagram, see `navigation.ts`).
 */
import { registerDiagramHooks } from '../editor/actions'
import { reconnectConnection, routeConnection } from './connections'
import { buildEdgeLayout } from '../layout/edges'
import { registerEdgeNotation, registerNodeNotation } from '../render/registry'
import { layoutBlock } from './layout'
import { openTargetOf } from './navigation'
import { registerSimpleSpaceQuickEdit } from './quickEdit'
import { BlockNode } from './render'

export * from './navigation'

export function registerSimpleSpaceNotations(): void {
  registerSimpleSpaceQuickEdit()
  registerDiagramHooks('SimpleSpaceDiagram', { longCanvas: true, zoomLimits: { min: 0.02, max: 8 }, reconnect: reconnectConnection, liveReconnect: true })
  registerNodeNotation('SimpleSpaceBlockView', { layout: layoutBlock, Render: BlockNode, openTarget: openTargetOf })
  registerEdgeNotation('SimpleSpaceConnectionView', {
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
        nameless: true
      }
    }
  })
}
