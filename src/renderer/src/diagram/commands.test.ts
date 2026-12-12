import { afterEach, describe, expect, it, vi } from 'vitest'
import { CommandIds, CommandRegistry, createDiagram, createNode } from '../commands'
import { listField, type Diagram, type Elem, type NodeView, type View } from '../model'
import { activeDiagram, projectStore } from '../store'
import { copySelection, pasteClipboard, registerDiagramCommands } from './commands'
import { setActiveEditor } from './editor/activeEditor'
import { decomposeFunction } from './idef0/decompose'
import { createIdef0Edge } from './idef0/gestures'
import { measurer } from './idef0/testkit'
import { computeDiagramLayout } from './layout/layoutDiagram'
import { setTextMeasurer } from './layout/measurer'
import { ensureNotations } from './notations'
import { openClassDiagramProject } from '../store/testProject'

function setup(clipboard: { readText(): Promise<string>; writeText?(text: string): Promise<void> }): { diagram: Diagram; view: View } {
  ensureNotations()
  vi.stubGlobal('navigator', { clipboard: { writeText: async () => undefined, ...clipboard } })
  openClassDiagramProject()
  const diagram = activeDiagram(projectStore.getState()) as Diagram
  const view = createNode(projectStore.getState().engine, { kind: 'Class', diagram, left: 0, top: 0 }).view as View
  projectStore.getState().select({ views: [view._id] })
  expect(copySelection()).toBe(true)
  return { diagram, view }
}

describe('paste command', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('Paste is available after a restart, when only the system clipboard holds the views', async () => {
    vi.resetModules()
    const commands = await import('./commands')
    const { CommandRegistry: Registry } = await import('../commands')
    const { projectStore: store } = await import('../store')
    const { openClassDiagramProject } = await import('../store/testProject')
    ;(await import('./notations')).ensureNotations()
    const registry = new Registry()
    const dispose = commands.registerDiagramCommands(registry, { getZoom: () => 1, setZoom: () => undefined })
    try {
      // File > New opens no diagram; Paste needs one open.
      openClassDiagramProject(store)
      expect(registry.isEnabled(commands.DiagramCommandIds.paste)).toBe(true)
    } finally {
      dispose()
    }
  })

  it('does not paste stale views when the system clipboard holds something else', async () => {
    const { diagram } = setup({ readText: async () => 'some text copied in another application' })
    const before = diagram.ownedViews.length
    expect(await pasteClipboard()).toEqual([])
    expect(diagram.ownedViews).toHaveLength(before)
  })

  it('falls back to the copied views when the system clipboard cannot be read', async () => {
    const { diagram } = setup({ readText: async () => Promise.reject(new Error('denied')) })
    const before = diagram.ownedViews.length
    expect(await pasteClipboard()).toHaveLength(1)
    expect(diagram.ownedViews).toHaveLength(before + 1)
  })

  it('tells the user why views were not pasted into another kind of diagram', async () => {
    const notify = vi.fn()
    const dispose = registerDiagramCommands(new CommandRegistry(), { getZoom: () => 1, setZoom: () => undefined, canHostView: () => false, notify })
    try {
      let text = ''
      const { diagram } = setup({ readText: async () => text, writeText: async (t) => void (text = t) })
      const store = projectStore.getState()
      const usecase = createDiagram(store.engine, 'UseCaseDiagram', diagram._parent as Elem).diagram
      store.openDiagram(usecase._id)
      expect(await pasteClipboard()).toEqual([])
      expect(usecase.ownedViews).toHaveLength(0)
      expect(notify).toHaveBeenCalledWith(expect.stringContaining('cannot be pasted into this kind of diagram'))
    } finally {
      dispose()
    }
  })

  it('pastes a RAD activity into the role it lands in, as a new element of that role', async () => {
    ensureNotations()
    vi.stubGlobal('navigator', { clipboard: { readText: async () => Promise.reject(new Error('denied')), writeText: async () => undefined } })
    projectStore.getState().newProject()
    const store = projectStore.getState()
    const diagram = createDiagram(store.engine, 'RADDiagram', store.project as Elem).diagram
    store.openDiagram(diagram._id)
    const engine = projectStore.getState().engine
    const roleA = createNode(engine, { kind: 'RADRole', diagram, left: 20, top: 40, width: 220, height: 360 }).view as View
    const roleB = createNode(engine, { kind: 'RADRole', diagram, left: 300, top: 40, width: 220, height: 360 }).view as View
    const activity = createNode(engine, { kind: 'RADActivity', diagram, left: 60, top: 100, container: roleA }).view as View
    projectStore.getState().select({ views: [activity._id] })
    expect(copySelection()).toBe(true)
    // Paste with the viewport centered inside role B.
    setActiveEditor({ diagramId: diagram._id, viewportCenter: () => ({ x: 400, y: 200 }), viewport: () => ({ rect: { left: 0, top: 0, width: 800, height: 400 }, zoom: 1 }), fitToWindow: () => undefined, zoomKeepingCenter: () => undefined,
    zoomToView: () => undefined,
    acceptsPictures: () => false,
    pasteImage: () => undefined, openQuickEdit: () => undefined, focus: () => undefined })
    try {
      const [id] = await pasteClipboard()
      const pasted = projectStore.getState().repository.get(id as string) as View
      expect(pasted.containerView).toBe(roleB)
      expect(pasted.model).not.toBe(activity.model)
      expect(pasted.model?._parent).toBe(roleB.model)
      expect(pasted.model?.['name']).toBe(activity.model?.['name'])
      // The original stays in role A; one undo removes the pasted element.
      expect(activity.model?._parent).toBe(roleA.model)
      const elementsOfB = (): number => ((roleB.model as Elem)['elements'] as Elem[]).length
      expect(elementsOfB()).toBe(1)
      projectStore.getState().undo()
      expect(elementsOfB()).toBe(0)
    } finally {
      setActiveEditor(null)
    }
  })
})

describe('deleting from the menu', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** The app's order: diagram commands first; `edit.delete` must not be left to the core one. */
  function withCommands(run: (registry: CommandRegistry) => void): void {
    vi.stubGlobal('navigator', { clipboard: { readText: async () => '', writeText: async () => undefined } })
    const registry = new CommandRegistry()
    const dispose = registerDiagramCommands(registry, { getZoom: () => 1, setZoom: () => undefined, canHostView: () => true, notify: () => undefined })
    try {
      run(registry)
    } finally {
      dispose()
    }
  }

  function idef0(): { top: Elem; child: Diagram; boxView: (n: number) => View } {
    ensureNotations()
    projectStore.getState().newProject()
    const store = projectStore.getState()
    const model = createDiagram(store.engine, 'IDEF0Diagram', store.project as Elem).model as Elem
    const top = model['topFunction'] as Elem
    const child = decomposeFunction(store.engine, top, 3)
    store.openDiagram(child._id)
    const boxView = (n: number): View => child.ownedViews.find((v) => (v.model as Elem | null)?.['boxNumber'] === n) as View
    return { top, child, boxView }
  }

  const numbers = (top: Elem): number[] => (top['functions'] as Elem[]).map((f) => f['boxNumber'] as number).sort()

  it.each(['edit.delete', 'edit.cut'])('%s applies the IDEF0 rules: the box leaves the model and the numbers close up', (id) => {
    withCommands((registry) => {
      const { top, boxView } = idef0()
      projectStore.getState().select({ views: [boxView(2)._id] })
      registry.execute(id)
      expect(numbers(top)).toEqual([1, 2])
    })
  })

  it.each(['edit.delete', 'edit.cut'])('%s applies the RAD rules: the activity leaves the model', (id) => {
    withCommands((registry) => {
      ensureNotations()
      projectStore.getState().newProject()
      const store = projectStore.getState()
      const diagram = createDiagram(store.engine, 'RADDiagram', store.project as Elem).diagram
      store.openDiagram(diagram._id)
      const engine = projectStore.getState().engine
      const role = createNode(engine, { kind: 'RADRole', diagram, left: 20, top: 40, width: 220, height: 360 }).view as View
      const activity = createNode(engine, { kind: 'RADActivity', diagram, left: 60, top: 100, container: role }).view as View
      projectStore.getState().select({ views: [activity._id] })
      registry.execute(id)
      expect((role.model as Elem)['elements']).toHaveLength(0)
    })
  })
})

describe('delete commands on an IDEF0 diagram', () => {
  afterEach(() => setTextMeasurer(null))

  /** A new IDEF0 model whose A-0 has one control drawn from the frame edge, selected. */
  function contextWithControl(): { registry: CommandRegistry; dispose: () => void; model: Elem; diagram: Diagram } {
    ensureNotations()
    setTextMeasurer(measurer)
    projectStore.getState().newProject()
    const store = projectStore.getState()
    const plan = createDiagram(store.engine, 'IDEF0Diagram', store.project as Elem)
    const diagram = plan.diagram as Diagram
    store.openDiagram(diagram._id)
    const box = diagram.ownedViews.find((v) => v._type === 'IDEF0FunctionView') as NodeView
    const x = box.left + box.width / 2
    const env = { engine: store.engine, diagram, measurer }
    const id = createIdef0Edge(env, computeDiagramLayout(diagram, store.repository, measurer), { kind: 'IDEF0Arrow' }, null, box._id, { x, y: 70 }, { x, y: box.top + 2 })
    projectStore.getState().select({ views: [id as string] })
    const registry = new CommandRegistry()
    const dispose = registerDiagramCommands(registry, { getZoom: () => 1, setZoom: () => undefined, canHostView: () => true, notify: () => undefined })
    return { registry, dispose, model: plan.model as Elem, diagram }
  }

  for (const command of [CommandIds.editDeleteFromModel, CommandIds.editDelete]) {
    it(`${command} removes a boundary arrow together with its port, as the Delete key does`, () => {
      const { registry, dispose, model, diagram } = contextWithControl()
      try {
        expect(listField(model, 'ports')).toHaveLength(1)
        registry.execute(command)
        expect(listField(model, 'arrows')).toHaveLength(0)
        expect(listField(model, 'ports')).toHaveLength(0)
        expect(diagram.ownedViews.filter((v) => v._type === 'IDEF0PortView' || v._type === 'IDEF0ArrowView')).toHaveLength(0)
        projectStore.getState().undo()
        expect(listField(model, 'ports')).toHaveLength(1)
        expect(listField(model, 'arrows')).toHaveLength(1)
      } finally {
        dispose()
      }
    })
  }
})
