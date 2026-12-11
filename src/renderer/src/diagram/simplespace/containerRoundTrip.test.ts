/**
 * A Simple Space project saved as .ssp and opened again is the same project: nested blocks, a note, highlights,
 * a picture shared by two blocks, and a T branch hanging on its line.
 */
import { describe, expect, it } from 'vitest'
import { createDiagram, createEdge, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type EdgeView, type Elem, type View } from '../../model'
import { innerDiagramOf } from '../../model/factories-simplespace'
import { readMdj, writeMdj } from '../../format/mdj'
import { packSimpleSpace, unpackSimpleSpace } from '../../format/simpleSpaceFile'
import { ensureNotations } from '../notations'
import { serializeMarks } from './marks'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9Qz3AAAAEgAJcHr1lRAAAAAElFTkSuQmCC'

function project() {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const root = repository.project as Elem
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', root).diagram as Diagram
  const block = (left: number, top: number, width = 160, height = 90): View =>
    createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left, top, width, height }).view as View
  const line = (tail: View, head: View): EdgeView => createEdge(engine, { kind: 'SimpleSpaceConnection', diagram, tail, head }).view as EdgeView
  const a = block(0, 0)
  const b = block(400, 0)
  const trunk = line(a, b)
  const c = block(200, 200)
  const branch = line(a, c)
  engine.transact('hang', (bl) => bl.set(branch, 'tailAnchor', `on:${trunk._id}`))
  // A nested block inside A, and a note.
  const inner = innerDiagramOf(a.model as Elem) as Diagram
  createNode(engine, { kind: 'SimpleSpaceBlock', diagram: inner, left: 10, top: 10, width: 120, height: 60 })
  createNode(engine, { kind: 'SimpleSpaceNote', diagram, left: 600, top: 200, width: 200, height: 120 })
  // Text, highlights and a picture; the picture is shared by A and B.
  engine.transact('text', (bl) => {
    bl.set(a.model as Elem, 'name', 'Fisio')
    bl.set(a.model as Elem, 'body', 'Hola mundo')
    bl.set(a.model as Elem, 'marks', serializeMarks([{ field: 'body', start: 0, end: 4, color: '#ffe066' }]))
    bl.set(a.model as Elem, 'image', PNG)
    bl.set(b.model as Elem, 'image', PNG)
  })
  return { repository, root, a, b, c, branch, trunk }
}

describe('a Simple Space project through the .ssp file', () => {
  it('opens to the same project text it was saved from', async () => {
    const { root } = project()
    const text = writeMdj(root)
    const reopened = await unpackSimpleSpace(await packSimpleSpace(text))
    expect(writeMdj(readMdj(reopened).project)).toBe(text)
  })

  it('keeps nested blocks, the note, highlights, the picture and the T branch', async () => {
    const { root, a, branch, trunk } = project()
    const { repository } = readMdj(await unpackSimpleSpace(await packSimpleSpace(writeMdj(root))))
    const fisio = repository.get(a.model?._id) as Elem
    expect(fisio['name']).toBe('Fisio')
    expect(fisio['marks']).toBe(serializeMarks([{ field: 'body', start: 0, end: 4, color: '#ffe066' }]))
    expect(fisio['image']).toBe(PNG)
    expect(repository.get(branch._id)?.['tailAnchor']).toBe(`on:${trunk._id}`)
    expect([...repository.elements()].filter((e) => e['note'] === true)).toHaveLength(1)
    expect([...repository.elements()].filter((e) => e._type === 'SimpleSpaceBlock' && e['note'] !== true)).toHaveLength(4)
  })

  it('stores the picture shared by two blocks once', async () => {
    const { root } = project()
    const file = await packSimpleSpace(writeMdj(root))
    const { readZip } = await import('../../format/zip')
    const pictures = Object.keys(readZip(file)).filter((n) => n.startsWith('images/'))
    expect(pictures).toHaveLength(1)
  })
})
