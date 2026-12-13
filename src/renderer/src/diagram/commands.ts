/**
 * Diagram commands registered into the shared `CommandRegistry` (IDs follow the shell's menu ids,
 * spec 02 §2–3): select all, clipboard (cut/copy/paste/duplicate), zoom, alignment and z-order,
 * line style and view format toggles, nudge and quick edit. IDs that another module already
 * registered are skipped, so registration order does not matter.
 */
import { CommandIds, deleteFromModel, deleteFromView, setFieldsOfAll, type CommandDefinition, type CommandRegistry } from '../commands'
import { fieldOf, isKindOf, type Diagram, type Elem, type View } from '../model'
import { activeDiagram, projectStore, selectedModels, selectedViews } from '../store'
import { LineStyle, stepZoom, ZOOM } from './core'
import { canCopyViewsOf, copyViews, duplicateViews, parseClipboard, pasteViews, PasteError, serializeClipboard, type ViewClipboardPayload, type ViewHostPredicate } from './clipboard'
import { deleteViews, findDropContainer, moveSelection, type DiagramEnv } from './editor/actions'
import { getActiveEditor } from './editor/activeEditor'
import { ALIGN_OPS, alignViews, reorderViews } from './editor/alignment'
import { computeDiagramLayout } from './layout/layoutDiagram'
import { getTextMeasurer } from './layout/measurer'
import { deleteIdef0Elements } from './idef0/deletion'
import { CASCADE_STEP_PX, nextPasteCenter, resetCascade } from './pasteCascade'
import { isSimpleSpaceDiagram } from './simplespace/navigation'

export interface DiagramCommandContext {
  getZoom(): number
  setZoom(zoom: number): void
  /** Which view types a diagram type may hold, for views pasted from another diagram type (default: none). */
  canHostView?: ViewHostPredicate
  /** Tells the user why a paste was refused (default: console warning). */
  notify?(message: string): void
}

/** Command IDs registered by `registerDiagramCommands`. */
export const DiagramCommandIds = {
  selectAll: 'edit.select-all',
  cut: 'edit.cut',
  delete: 'edit.delete',
  copy: 'edit.copy',
  paste: 'edit.paste',
  duplicate: 'edit.duplicate',
  zoomIn: 'view.zoom-in',
  zoomOut: 'view.zoom-out',
  actualSize: 'view.actual-size',
  fitToWindow: 'view.fit-to-window',
  zoomToSelection: 'view.zoom-to-selection',
  lineRectilinear: 'format.linestyle.rectilinear',
  lineOblique: 'format.linestyle.oblique',
  lineRoundRect: 'format.linestyle.roundrect',
  lineCurve: 'format.linestyle.curve',
  autoResize: 'format.auto-resize',
  sendToBack: 'alignment.send-to-back',
  bringToFront: 'alignment.bring-to-front',
  nudgeLeft: 'diagram.nudge-left',
  nudgeRight: 'diagram.nudge-right',
  nudgeUp: 'diagram.nudge-up',
  nudgeDown: 'diagram.nudge-down',
  quickEdit: 'diagram.quick-edit'
} as const

// ---------------------------------------------------------------------------------------------
// Clipboard storage: kept in memory and mirrored to the system clipboard as text.

let memoryClipboard: ViewClipboardPayload | null = null
let pasteContext: Pick<DiagramCommandContext, 'canHostView' | 'notify'> = {}

function writeSystemClipboard(text: string): void {
  try {
    void globalThis.navigator?.clipboard?.writeText(text).catch(() => undefined)
  } catch {
    // Clipboard API unavailable (tests, unfocused window).
  }
}

/**
 * The payload to paste: the system clipboard's when it holds OpenUML views, nothing when it holds
 * anything else (copied after the views, so the views are stale), and the in-memory copy only when
 * the system clipboard cannot be read.
 */
async function clipboardPayload(): Promise<ViewClipboardPayload | null> {
  let text: string | undefined
  try {
    text = await globalThis.navigator?.clipboard?.readText()
  } catch {
    return memoryClipboard
  }
  if (text === undefined) return memoryClipboard
  return parseClipboard(text)
}

function isTextFieldFocused(): boolean {
  const el = globalThis.document?.activeElement as HTMLElement | null | undefined
  if (!el) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable === true
}

function nativeEdit(command: 'copy' | 'cut' | 'paste' | 'selectAll'): boolean {
  if (!isTextFieldFocused()) return false
  globalThis.document.execCommand(command)
  return true
}

// ---------------------------------------------------------------------------------------------

function state() {
  return projectStore.getState()
}

function envOf(diagram: Diagram): DiagramEnv {
  return { engine: state().engine, diagram, measurer: getTextMeasurer() }
}

function currentDiagram(): Diagram | null {
  return activeDiagram(state())
}

function selection(): View[] {
  return selectedViews(state())
}

/** Deletes the selected views under the rules of the diagram they are on (IDEF0, RAD). */
function deleteSelection(name?: string): void {
  const diagram = currentDiagram()
  if (diagram) deleteViews(envOf(diagram), state().selectedViewIds, name)
  else deleteFromView(state().engine, selection(), name)
}

function selectViews(ids: readonly string[]): void {
  state().select({ views: ids })
}

/**
 * Delete from Model with the diagram rules (an IDEF0 arrow takes its unused boundary port with it,
 * linked arrows on other levels follow), everything else generically: one undo step.
 */
export function deleteModelElements(elements: readonly Elem[], name = 'Delete from Model'): void {
  const engine = state().engine
  engine.transact(name, () => {
    const rest = deleteIdef0Elements(engine, elements, getTextMeasurer())
    if (rest.length > 0) deleteFromModel(engine, rest)
  })
}

/** Copies the selected views; returns true when something was copied. */
export function copySelection(): boolean {
  const diagram = currentDiagram()
  if (!diagram) return false
  const s = state()
  const layout = computeDiagramLayout(diagram, s.repository, getTextMeasurer())
  const payload = copyViews(s.repository, diagram, s.selectedViewIds, layout)
  if (!payload) return false
  memoryClipboard = payload
  resetCascade()
  writeSystemClipboard(serializeClipboard(payload))
  return true
}

/**
 * Puts each pasted node that is in no container into the container it landed in (e.g. a RAD
 * activity pasted into another role belongs to that role), as moving it there would.
 */
function settleIntoContainers(diagram: Diagram, ids: readonly string[]): void {
  const env = envOf(diagram)
  const layout = computeDiagramLayout(diagram, state().repository, env.measurer)
  for (const id of ids) {
    const view = state().repository.get(id) as View | undefined
    const box = layout.nodes.get(id)?.box
    if (!view || !box || !isKindOf(view, 'NodeView') || view.containerView) continue
    const container = findDropContainer(env, layout, { x: box.left + box.width / 2, y: box.top + box.height / 2 }, [view])
    if (container) moveSelection(env, [id], 0, 0, { container }, layout)
  }
}

/** Pastes or duplicates as one undo step: the new elements and views, then their containment. */
function pasteInto(diagram: Diagram, name: string, paste: () => string[]): string[] {
  return state().engine.transact(name, () => {
    const ids = paste()
    settleIntoContainers(diagram, ids)
    return ids
  })
}

/** Pastes the clipboard into the active diagram, centered in its viewport. */
/** The picture on the system clipboard (a copied image), or null. */
async function clipboardPicture(): Promise<Blob | null> {
  try {
    for (const item of (await globalThis.navigator?.clipboard?.read()) ?? []) {
      const type = item.types.find((t) => t.startsWith('image/'))
      if (type) return await item.getType(type)
    }
  } catch {
    // The clipboard cannot be read (or holds no picture): the views are pasted instead.
  }
  return null
}

/** The model state: changes whenever an operation is done or undone. */
function modelMark(): string {
  const point = state().engine.savePoint
  return `${point.top ?? ''}:${point.bypassCount}`
}

/** The duplicate offset: one cascade step on screen in a Simple Space, 20 diagram units elsewhere. */
function duplicateOffset(diagram: Diagram): { x: number; y: number } {
  const editor = getActiveEditor(diagram._id)
  if (!editor || !isSimpleSpaceDiagram(diagram)) return { x: 20, y: 20 }
  const step = CASCADE_STEP_PX / (editor.viewport().zoom || 1)
  return { x: step, y: step }
}

export async function pasteClipboard(): Promise<string[]> {
  const diagram = currentDiagram()
  if (!diagram) return []
  // A copied picture goes onto a diagram that takes pictures (Simple Space): inside the selected block, else on its own. The views on the clipboard are kept otherwise.
  const editor = getActiveEditor(diagram._id)
  if (editor?.acceptsPictures()) {
    const picture = await clipboardPicture()
    if (picture) {
      editor.pasteImage(picture, true)
      return []
    }
  }
  const payload = await clipboardPayload()
  if (!payload) return []
  // In a Simple Space, repeated pastes go in a cascade; elsewhere in the middle of the visible area.
  const cascade = editor && isSimpleSpaceDiagram(diagram) ? nextPasteCenter({ payload, diagramId: diagram._id, mark: modelMark(), viewport: editor.viewport() }) : null
  const center = cascade?.center ?? editor?.viewportCenter()
  try {
    const ids = pasteInto(diagram, 'Paste', () => pasteViews(state().engine, diagram, payload, center, pasteContext.canHostView))
    if (ids.length > 0) cascade?.pasted(modelMark())
    selectViews(ids)
    return ids
  } catch (err) {
    const message = `Cannot paste: ${(err as Error).message}`
    if (err instanceof PasteError && pasteContext.notify) pasteContext.notify(message)
    else console.warn(message)
    return []
  }
}

function setLineStyle(style: LineStyle): void {
  const edges = selection().filter((v) => isKindOf(v, 'EdgeView'))
  if (edges.length > 0) setFieldsOfAll(state().engine, edges, { lineStyle: style }, 'Change Line Style')
}

function lineStyleChecked(style: LineStyle): boolean {
  const edges = selection().filter((v) => isKindOf(v, 'EdgeView'))
  return edges.length > 0 && edges.every((e) => e['lineStyle'] === style)
}

/** Boolean view format toggles (spec 02 §2.4); applied to the selected views that have the field. */
const FORMAT_TOGGLES: ReadonlyArray<readonly [id: string, field: string, label: string]> = [
  ['format.auto-resize', 'autoResize', 'Auto Resize'],
  ['format.show-shadow', 'showShadow', 'Show Shadow'],
  ['format.word-wrap', 'wordWrap', 'Word Wrap'],
  ['format.lock', 'locked', 'Lock Position and Size'],
  ['format.show-visibility', 'showVisibility', 'Show Visibility'],
  ['format.show-namespace', 'showNamespace', 'Show Namespace'],
  ['format.show-property', 'showProperty', 'Show Property'],
  ['format.show-type', 'showType', 'Show Type'],
  ['format.show-multiplicity', 'showMultiplicity', 'Show Multiplicity'],
  ['format.show-operation-signature', 'showOperationSignature', 'Show Operation Signature'],
  ['format.suppress-attributes', 'suppressAttributes', 'Suppress Attributes'],
  ['format.suppress-operations', 'suppressOperations', 'Suppress Operations'],
  ['format.suppress-literals', 'suppressLiterals', 'Suppress Literals']
]

function viewsWithField(field: string): View[] {
  return selection().filter((v) => fieldOf(v, field) !== undefined)
}

const ALIGN_LABELS: Record<string, string> = {
  'align-left': 'Align Left',
  'align-right': 'Align Right',
  'align-center': 'Align Center',
  'align-top': 'Align Top',
  'align-bottom': 'Align Bottom',
  'align-middle': 'Align Middle',
  'space-equally-horizontally': 'Space Equally Horizontally',
  'space-equally-vertically': 'Space Equally Vertically',
  'set-width-equally': 'Set Width Equally',
  'set-height-equally': 'Set Height Equally',
  'set-size-equally': 'Set Size Equally',
  'make-same-size': 'Make Same Size'
}

/**
 * Registers the diagram commands. Returns a function that unregisters the ones registered here.
 */
export function registerDiagramCommands(registry: CommandRegistry, ctx: DiagramCommandContext): () => void {
  const disposers: Array<() => void> = []
  pasteContext = { canHostView: ctx.canHostView, notify: ctx.notify }
  disposers.push(() => {
    pasteContext = {}
  })
  const add = (command: CommandDefinition): void => {
    if (!registry.has(command.id)) disposers.push(registry.register(command))
  }
  const hasDiagram = (): boolean => currentDiagram() !== null
  const hasSelection = (): boolean => hasDiagram() && state().selectedViewIds.length > 0

  add({
    id: DiagramCommandIds.selectAll,
    label: 'Select All',
    isEnabled: hasDiagram,
    run: () => {
      if (nativeEdit('selectAll')) return
      const diagram = currentDiagram()
      if (diagram) selectViews(diagram.ownedViews.filter((v) => v.visible !== false).map((v) => v._id))
    }
  })
  add({
    id: DiagramCommandIds.copy,
    label: 'Copy',
    isEnabled: () => isTextFieldFocused() || (hasSelection() && canCopyViewsOf(currentDiagram() as Diagram)),
    run: () => {
      if (!nativeEdit('copy')) copySelection()
    }
  })
  add({
    id: DiagramCommandIds.cut,
    label: 'Cut',
    isEnabled: () => isTextFieldFocused() || (hasSelection() && canCopyViewsOf(currentDiagram() as Diagram)),
    run: () => {
      if (nativeEdit('cut')) return
      if (copySelection()) deleteSelection('Cut')
    }
  })
  // Delete and Delete from Model follow the diagram's rules from the menus and shortcuts too, as
  // the Delete key on the canvas does (an IDEF0 arrow never leaves its boundary port behind).
  add({
    id: CommandIds.editDeleteFromModel,
    label: 'Delete from Model',
    isEnabled: () => selectedModels(state()).length > 0,
    run: () => deleteModelElements(selectedModels(state()))
  })
  add({
    id: DiagramCommandIds.delete,
    label: 'Delete',
    isEnabled: () => state().selectedViewIds.length > 0,
    run: () => deleteSelection()
  })
  add({
    id: DiagramCommandIds.paste,
    label: 'Paste',
    // The system clipboard may hold views copied before a restart (or in another window), and it
    // cannot be read without asking (a browser prompts): Paste is offered on any diagram and does
    // nothing when the clipboard holds no views.
    isEnabled: () => isTextFieldFocused() || hasDiagram(),
    run: () => {
      if (nativeEdit('paste')) return undefined
      return pasteClipboard()
    }
  })
  add({
    id: DiagramCommandIds.duplicate,
    label: 'Duplicate',
    isEnabled: () => hasSelection() && canCopyViewsOf(currentDiagram() as Diagram),
    run: () => {
      const diagram = currentDiagram()
      if (!diagram) return
      const ids = pasteInto(diagram, 'Duplicate', () => duplicateViews(state().engine, diagram, state().selectedViewIds, duplicateOffset(diagram)))
      if (ids.length > 0) selectViews(ids)
    }
  })

  // Zoom.
  const zoomTo = (z: number): void => {
    const editor = getActiveEditor(state().activeDiagramId)
    if (editor) editor.zoomKeepingCenter(z)
    else ctx.setZoom(z)
  }
  add({ id: DiagramCommandIds.zoomIn, label: 'Zoom In', isEnabled: hasDiagram, run: () => zoomTo(stepZoom(ctx.getZoom(), 1)) })
  add({ id: DiagramCommandIds.zoomOut, label: 'Zoom Out', isEnabled: hasDiagram, run: () => zoomTo(stepZoom(ctx.getZoom(), -1)) })
  add({ id: DiagramCommandIds.actualSize, label: 'Actual Size', isEnabled: hasDiagram, run: () => zoomTo(ZOOM.default) })
  add({
    id: DiagramCommandIds.zoomToSelection,
    label: 'Zoom to Selection',
    isEnabled: hasSelection,
    run: () => {
      const id = state().selectedViewIds[0]
      if (id) getActiveEditor(state().activeDiagramId)?.zoomToView(id)
    }
  })
  add({
    id: DiagramCommandIds.fitToWindow,
    label: 'Fit to Window',
    isEnabled: hasDiagram,
    run: () => getActiveEditor(state().activeDiagramId)?.fitToWindow()
  })

  // Alignment and z-order.
  for (const op of ALIGN_OPS) {
    add({
      id: `alignment.${op}`,
      label: ALIGN_LABELS[op] ?? op,
      isEnabled: () => selection().filter((v) => isKindOf(v, 'NodeView')).length >= (op.startsWith('space') ? 3 : 2),
      run: () => {
        const diagram = currentDiagram()
        if (diagram) alignViews(envOf(diagram), state().selectedViewIds, op)
      }
    })
  }
  for (const [id, where, label] of [
    [DiagramCommandIds.bringToFront, 'front', 'Bring to Front'],
    [DiagramCommandIds.sendToBack, 'back', 'Send to Back']
  ] as const) {
    add({
      id,
      label,
      isEnabled: hasSelection,
      run: () => {
        const diagram = currentDiagram()
        if (diagram) reorderViews(envOf(diagram), state().selectedViewIds, where)
      }
    })
  }

  // Line styles.
  for (const [id, style, label] of [
    [DiagramCommandIds.lineRectilinear, LineStyle.Rectilinear, 'Rectilinear'],
    [DiagramCommandIds.lineOblique, LineStyle.Oblique, 'Oblique'],
    [DiagramCommandIds.lineRoundRect, LineStyle.RoundedRectilinear, 'Rounded Rectilinear'],
    [DiagramCommandIds.lineCurve, LineStyle.Curve, 'Curve']
  ] as const) {
    add({
      id,
      label,
      isEnabled: () => selection().some((v) => isKindOf(v, 'EdgeView')),
      isChecked: () => lineStyleChecked(style),
      run: () => setLineStyle(style)
    })
  }

  // View format toggles.
  for (const [id, field, label] of FORMAT_TOGGLES) {
    add({
      id,
      label,
      isEnabled: () => viewsWithField(field).length > 0,
      isChecked: () => {
        const views = viewsWithField(field)
        return views.length > 0 && views.every((v) => v[field] === true)
      },
      run: () => {
        const views = viewsWithField(field)
        if (views.length === 0) return
        const next = !views.every((v) => v[field] === true)
        setFieldsOfAll(state().engine, views, { [field]: next }, label)
      }
    })
  }

  // Nudge (arrow keys on the canvas): 1 unit, or one grid step when `step` is passed.
  const nudge = (dx: number, dy: number) => (step?: unknown) => {
    const diagram = currentDiagram()
    if (!diagram) return
    const k = typeof step === 'number' ? step : 1
    moveSelection(envOf(diagram), state().selectedViewIds, dx * k, dy * k)
  }
  add({ id: DiagramCommandIds.nudgeLeft, label: 'Nudge Left', isEnabled: hasSelection, run: nudge(-1, 0) })
  add({ id: DiagramCommandIds.nudgeRight, label: 'Nudge Right', isEnabled: hasSelection, run: nudge(1, 0) })
  add({ id: DiagramCommandIds.nudgeUp, label: 'Nudge Up', isEnabled: hasSelection, run: nudge(0, -1) })
  add({ id: DiagramCommandIds.nudgeDown, label: 'Nudge Down', isEnabled: hasSelection, run: nudge(0, 1) })
  add({
    id: DiagramCommandIds.quickEdit,
    label: 'Quick Edit',
    isEnabled: hasSelection,
    run: () => {
      const id = state().selectedViewIds[0]
      if (id) getActiveEditor(state().activeDiagramId)?.openQuickEdit(id)
    }
  })

  return () => disposers.forEach((d) => d())
}

