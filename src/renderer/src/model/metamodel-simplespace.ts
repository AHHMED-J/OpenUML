/**
 * Metaclasses of Simple Space, the plain-blocks diagram for everyone: a space holds blocks and the
 * connections between them; every block is itself a space (it owns an inner diagram), so blocks nest
 * to any depth. Registered by `metamodel.ts`. Names carry the `SimpleSpace` prefix so `.mdj` files
 * stay generic.
 */
import { bool, objs, real, str, t, type TypeDef } from './metamodel-dsl'

export const SIMPLESPACE_ENUMS: Record<string, readonly string[]> = {}

const SIMPLESPACE_MODEL_TYPES: TypeDef[] = [
  // The top of a space: its blocks, their connections and (in `ownedElements`) its diagram.
  t('SimpleSpaceSpace', 'ExtensibleModel', [objs('blocks', 'SimpleSpaceBlock'), objs('connections', 'SimpleSpaceConnection')]),
  // A block's name is its text. Its inner diagram lives in `ownedElements`, its content in `blocks`.
  // `body` is the paragraph under the title (either may be empty); `square` draws square corners, `image` is a picture (a data URL) above the text.
  // `bare` draws only the picture (no frame, no text): a picture on the canvas.
  t('SimpleSpaceBlock', 'SimpleSpaceSpace', [str('body', ''), bool('square', false), str('image', ''), bool('bare', false), bool('note', false), str('marks', '')]),
  t('SimpleSpaceConnection', 'DirectedRelationship', [bool('showArrow', true)])
]

const SIMPLESPACE_VIEW_TYPES: TypeDef[] = [
  t('SimpleSpaceDiagram', 'Diagram'),
  // `scale` sizes paddings, minimums and strokes: a view created at 50% zoom is drawn at 2 (so it looks as big as one created at 100%).
  t('SimpleSpaceBlockView', 'NodeView', [real('scale', 1)]),
  // A pinned end is "x,y" as fractions of the block's box (empty = where the line meets the border).
  t('SimpleSpaceConnectionView', 'UMLGeneralEdgeView', [str('tailAnchor', ''), str('headAnchor', ''), real('scale', 1)])
]

export const SIMPLESPACE_TYPES: TypeDef[] = [...SIMPLESPACE_MODEL_TYPES, ...SIMPLESPACE_VIEW_TYPES]
