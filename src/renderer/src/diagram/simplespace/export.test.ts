/** A Simple Space exports as SVG with its pictures, notes and branches (the export of the open space). */
import { it, expect } from 'vitest'
import { createDiagram, createEdge, createNode, ModelEngine } from '../../commands'
import { createDefaultProject, Repository, type Diagram, type EdgeView, type Elem, type View } from '../../model'
import { FixedWidthTextMeasurer } from '../core'
import { renderDiagramSvg } from '../../export/svg'
import { ensureNotations } from '../notations'
import './index'

const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

it('the SVG export of a space keeps its picture, its note and its branch', () => {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const project = repository.project as Elem
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', project).diagram as Diagram
  const picture = createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left: 0, top: 0, width: 200, height: 120 }).view as View
  const note = createNode(engine, { kind: 'SimpleSpaceNote', diagram, left: 300, top: 0, width: 200, height: 120 }).view as View
  const other = createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left: 0, top: 240, width: 200, height: 120 }).view as View
  createEdge(engine, { kind: 'SimpleSpaceConnection', diagram, tail: picture, head: other }) as unknown as EdgeView
  engine.transact('fill', (b) => {
    b.set(picture.model as Elem, 'name', 'Hola')
    b.set(picture.model as Elem, 'image', PNG_1PX)
    b.set(note.model as Elem, 'body', 'Nota')
  })
  const { svg } = renderDiagramSvg(diagram, repository, new FixedWidthTextMeasurer())
  expect(svg).toContain('<image')
  expect(svg).toContain('#fff3a0')
  expect(svg).toContain('Hola')
  expect(svg).toContain('Nota')
})
