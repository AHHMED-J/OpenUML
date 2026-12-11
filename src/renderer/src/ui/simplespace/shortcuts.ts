/**
 * The keys of a Simple Space: the one source for the sheet in the sidebar, the atajos.md table and the
 * collision test. A key may appear once per context: "editor" keys work in the editor, "viewer" in the
 * viewer, "both" in either. Letter keys stop while typing (see useSimpleSpaceKeys).
 */
type ShortcutContext = 'editor' | 'viewer' | 'both'

export interface SpaceShortcut {
  readonly keys: string
  readonly what: string
  readonly context: ShortcutContext
}

export const SPACE_SHORTCUTS: readonly SpaceShortcut[] = [
  { keys: 'W A S D', what: 'Go to the next block (also the arrow keys)', context: 'both' },
  { keys: 'Tab', what: 'Open the selected block', context: 'both' },
  { keys: 'Shift+Tab', what: 'Up one level', context: 'both' },
  { keys: 'Ctrl/Cmd+Enter', what: 'Open the selected block', context: 'both' },
  { keys: 'Ctrl/Cmd+Up', what: 'Up one level', context: 'both' },
  { keys: 'Backspace / Esc', what: 'Up one level (viewer)', context: 'viewer' },
  { keys: 'R', what: 'Editor / viewer', context: 'both' },
  { keys: 'Q / Esc', what: 'Select (leaves the tool)', context: 'editor' },
  { keys: 'E / F', what: 'Rounded / square block', context: 'editor' },
  { keys: 'C / X', what: 'Line / arrow', context: 'editor' },
  { keys: 'Shift+E/F/C/X', what: 'The same tool, locked until Esc or Q', context: 'editor' },
  { keys: 'Alt+W A S D', what: 'Nudge the selection', context: 'editor' },
  { keys: 'Double-click a tool', what: 'Lock the tool (a lock icon shows)', context: 'editor' }
]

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
