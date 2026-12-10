/**
 * Simple Space notation: plain blocks with text, connections (with or without an arrow) and blocks
 * that hold a diagram of their own. Double-clicking the text of a block edits it; double-clicking the
 * rest of the block enters it (`openTarget` = the block's inner diagram, see `navigation.ts`).
 */
import { registerDiagramHooks, type DiagramEnv } from '../editor/actions'
import type { OperationBuilder } from '../../commands'
import type { NodeView } from '../../model'
import { DEFAULT_FONT, type Rect } from '../core'
import type { Font } from '../../model'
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
    reconnect: reconnectConnection,
    liveReconnect: true,
    resized: scaleTextOnResize,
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

/** Smallest text size a block can shrink to. */
const MIN_TEXT_SIZE = 6

/**
 * A block's text grows and shrinks with the block, like a picture that is stretched: the size is the
 * size it had when the resize began, times the smaller of the two side ratios (so it fits both ways),
 * rounded to whole points. Its title and paragraph follow, since they take the block's font.
 */
export function scaleTextOnResize(b: OperationBuilder, _env: DiagramEnv, view: NodeView, from: Rect, to: Rect): void {
  // A block made with the default font keeps no font of its own: it takes the default one.
  const font = (view['font'] as Font | undefined) ?? DEFAULT_FONT
  if (from.width <= 0 || from.height <= 0) return
  const factor = Math.min(to.width / from.width, to.height / from.height)
  if (!Number.isFinite(factor) || factor <= 0) return
  const size = Math.max(MIN_TEXT_SIZE, Math.round(font.size * factor))
  if (size !== font.size) b.set(view, 'font', { ...font, size })
}
