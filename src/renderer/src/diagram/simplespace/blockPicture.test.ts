/** A picture goes inside an existing block (dropped on it, or added with it selected), not as a new block. */
import { describe, expect, it } from 'vitest'
import { createDiagram, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type Elem, type View } from '../../model'
import { ensureNotations } from '../notations'
import { getTextMeasurer } from '../layout/measurer'
import { setBlockPicture } from './picture'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9Qz3AAAAEgAJcHr1lRAAAAAElFTkSuQmCC'

function setup() {
  ensureNotations()
  const engine = new ModelEngine(new Repository(createDefaultProject()))
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', engine.repository.project as Elem).diagram as Diagram
  const env = { engine, diagram, measurer: getTextMeasurer() }
  const block = (): View => createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left: 0, top: 0, width: 160, height: 90 }).view as View
  return { engine, env, block }
}

describe('setBlockPicture', () => {
  it('sets the picture of the block, as one undo step', () => {
    const { engine, env, block } = setup()
    const view = block()
    expect(setBlockPicture(env, view._id, PNG)).toBe(true)
    expect(view.model?.['image']).toBe(PNG)
    engine.undo()
    expect(view.model?.['image']).toBe('')
  })

  it('refuses text that is not a picture, a missing view and a block that is only a picture', () => {
    const { engine, env, block } = setup()
    const view = block()
    expect(setBlockPicture(env, view._id, 'not a picture')).toBe(false)
    expect(setBlockPicture(env, 'nope', PNG)).toBe(false)
    engine.transact('bare', (b) => b.set(view.model as Elem, 'bare', true))
    expect(setBlockPicture(env, view._id, PNG)).toBe(false)
  })
})
