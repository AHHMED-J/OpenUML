/**
 * The keys of a Simple Space: the one source for the sheet in the sidebar, the atajos.md table and the
 * collision test. A key may appear once per context: "editor" keys work in the editor, "viewer" in the
 * viewer, "both" in either. Letter keys stop while typing (see useSimpleSpaceKeys).
 */
type ShortcutContext = 'editor' | 'viewer' | 'both'

/** The sections of the sheet, in order. */
export const SHORTCUT_GROUPS = ['Navigation', 'Tools', 'Editing', 'View'] as const
type ShortcutGroup = (typeof SHORTCUT_GROUPS)[number]

export interface SpaceShortcut {
  readonly keys: string
  readonly what: string
  readonly context: ShortcutContext
  readonly group: ShortcutGroup
}

export const SPACE_SHORTCUTS: readonly SpaceShortcut[] = [
  { keys: 'W A S D', what: 'Go to the next block (also the arrow keys)', context: 'both', group: 'Navigation' },
  { keys: 'Tab', what: 'Open the selected block', context: 'both', group: 'Navigation' },
  { keys: 'Shift+Tab', what: 'Up one level', context: 'both', group: 'Navigation' },
  { keys: 'Ctrl/Cmd+Enter', what: 'Open the selected block', context: 'both', group: 'Navigation' },
  { keys: 'Ctrl/Cmd+Up', what: 'Up one level', context: 'both', group: 'Navigation' },
  { keys: 'Backspace / Esc', what: 'Up one level (viewer)', context: 'viewer', group: 'Navigation' },
  { keys: 'R', what: 'Editor / viewer', context: 'both', group: 'View' },
  { keys: 'Q / Esc', what: 'Select (leaves the tool)', context: 'editor', group: 'Tools' },
  { keys: 'E / F', what: 'Rounded / square block', context: 'editor', group: 'Tools' },
  { keys: 'T', what: 'Note', context: 'editor', group: 'Tools' },
  { keys: 'C / X', what: 'Line / arrow', context: 'editor', group: 'Tools' },
  { keys: 'G', what: 'Image: add a picture from a file', context: 'editor', group: 'Tools' },
  { keys: 'Shift+E/F/T/C/X', what: 'The same tool, locked until Esc or Q', context: 'editor', group: 'Tools' },
  { keys: 'Double-click a tool', what: 'Lock the tool (a lock icon shows)', context: 'editor', group: 'Tools' },
  { keys: 'Double-click a text', what: 'Edit it, with the caret where you click', context: 'editor', group: 'Editing' },
  { keys: 'Alt+W A S D', what: 'Nudge the selection', context: 'editor', group: 'Editing' },
  { keys: 'Ctrl/Cmd+Z', what: 'Undo', context: 'editor', group: 'Editing' },
  { keys: 'Shift+Ctrl/Cmd+Z', what: 'Redo', context: 'editor', group: 'Editing' },
  { keys: 'Ctrl/Cmd+Alt+0', what: 'Zoom to the selected block', context: 'both', group: 'View' }
]

/**
 * The key of each tool of the Tools panel, by physical key (`KeyboardEvent.code`): the panel shows it beside the tool and
 * the keyboard picks the tool with it. "select" and "image" are the panel's own buttons; the others are palette item ids.
 */
export const TOOL_KEYS: Readonly<Record<string, string>> = {
  KeyQ: 'select',
  KeyE: 'simplespace-block',
  KeyF: 'simplespace-square',
  KeyT: 'simplespace-note',
  KeyC: 'simplespace-connection',
  KeyX: 'simplespace-arrow',
  KeyG: 'image'
}

/** The key shown for a tool of the panel ("E" for the rounded block), or undefined when it has none. */
export function toolKeyOf(toolId: string): string | undefined {
  const code = Object.keys(TOOL_KEYS).find((c) => TOOL_KEYS[c] === toolId)
  return code?.replace(/^Key/, '')
}

/**
 * A key written as in the table, in parts for the sheet: the keys (pills) and what goes between them. "Ctrl/Cmd+Enter"
 * → Ctrl/Cmd, +, Enter; "W A S D" → W, A, S, D; "Q / Esc" → Q, /, Esc; "Double-click a tool" → Double-click, a tool.
 */
export function keyParts(keys: string): Array<{ kind: 'key' | 'text'; text: string }> {
  const parts: Array<{ kind: 'key' | 'text'; text: string }> = []
  const click = /^(Double-click)\s+(.*)$/.exec(keys)
  if (click) return [{ kind: 'key', text: click[1] ?? '' }, { kind: 'text', text: click[2] ?? '' }]
  keys.split(' / ').forEach((alternative, i) => {
    if (i > 0) parts.push({ kind: 'text', text: '/' })
    alternative.split('+').forEach((combo, j) => {
      if (j > 0) parts.push({ kind: 'text', text: '+' })
      for (const key of combo.split(' ')) if (key !== '') parts.push({ kind: 'key', text: key })
    })
  })
  return parts
}

/** The keys used twice in one context (a clash): an empty list when the table is clean. */
export function duplicateShortcutKeys(list: readonly SpaceShortcut[] = SPACE_SHORTCUTS): string[] {
  const seen = new Map<string, number>()
  const clashes: string[] = []
  for (const s of list) {
    const contexts = s.context === 'both' ? ['editor', 'viewer'] : [s.context]
    for (const c of contexts) {
      // Each key is split on " / " so "Q / Esc" and "Esc" can be compared key by key.
      for (const k of s.keys.split(' / ')) {
        const id = `${c}:${k}`
        const n = (seen.get(id) ?? 0) + 1
        seen.set(id, n)
        if (n === 2) clashes.push(id)
      }
    }
  }
  return clashes
}

/** The table as Markdown (for ~/Documents/OpenUML/simple-space/atajos.md). */
export function shortcutsMarkdown(list: readonly SpaceShortcut[] = SPACE_SHORTCUTS): string {
  const where: Record<ShortcutContext, string> = { editor: 'Editor', viewer: 'Viewer', both: 'Both' }
  const rows = list.map((s) => `| ${s.keys} | ${s.what} | ${where[s.context]} |`)
  return ['| Key | Action | Mode |', '| --- | --- | --- |', ...rows].join('\n') + '\n'
}
