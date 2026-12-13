/**
 * A picture placed on a Simple Space canvas (pasted, or dropped from another app): a block that shows
 * only the picture (`bare`). It is an ordinary block, so it moves, resizes, connects and nests like one.
 */
import { createNode } from '../../commands'
import { isKindOf, type Point, type View } from '../../model'
import { currentCreationScale, withGeometry, type DiagramEnv } from '../editor/actions'
import type { DiagramLayout } from '../layout/types'
import { imageOf } from './image'

/** Width of a new picture on screen (it is the same on screen at any zoom), in pixels. */
export const PICTURE_SCREEN_WIDTH = 240
/** Smallest a new picture is, in units of the creation size. */
const MIN_EDGE = 16

/**
 * Adds a picture block centered on `at`, one operation (one undo). Its size on screen is the same at
 * any zoom (see `currentCreationScale`). Returns the new view's ID, or null for a picture that is not one.
 */
export function addPictureAt(env: DiagramEnv, layout: DiagramLayout, url: string, at: Point, natural: { readonly width: number; readonly height: number }): string | null {
  void layout
  if (!imageOf(url) || natural.width <= 0 || natural.height <= 0) return null
  const k = currentCreationScale()
  const width = Math.round(PICTURE_SCREEN_WIDTH * k)
  const height = Math.max(Math.round(MIN_EDGE * k), Math.round((width * natural.height) / natural.width))
  return withGeometry(env, 'Add Picture', (b) => {
    const plan = createNode(env.engine, {
      kind: 'SimpleSpaceBlock',
      diagram: env.diagram,
      left: Math.round(at.x - width / 2),
      top: Math.round(at.y - height / 2),
      width,
      height
    })
    if (!plan.model || !plan.view) return null
    b.set(plan.model, 'image', url)
    b.set(plan.model, 'bare', true)
    return plan.view._id
  })
}

/**
 * Puts a picture inside an existing block (it shows above the block's text), one operation. False for a view that is
 * not a block, or a block that is only a picture (that one takes no text or second picture).
 */
export function setBlockPicture(env: DiagramEnv, viewId: string, url: string): boolean {
  if (!imageOf(url)) return false
  const view = env.engine.repository.get(viewId) as View | undefined
  const model = view && isKindOf(view, 'NodeView') ? view.model : null
  if (!model || !isKindOf(model, 'SimpleSpaceBlock') || model['bare'] === true) return false
  env.engine.transact('Set Image', (b) => b.set(model, 'image', url))
  return true
}
