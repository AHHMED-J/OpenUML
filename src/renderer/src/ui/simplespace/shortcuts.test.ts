import { describe, expect, it } from 'vitest'
import { duplicateShortcutKeys, keyParts, SHORTCUT_GROUPS, shortcutsMarkdown, SPACE_SHORTCUTS, TOOL_KEYS, toolKeyOf } from './shortcuts'

describe('the Simple Space keys', () => {
  it('no key is used twice in the same context', () => {
    expect(duplicateShortcutKeys()).toEqual([])
  })

  it('a clash is reported: the same key in one context twice', () => {
    const clashes = duplicateShortcutKeys([
      { keys: 'R', what: 'one', context: 'both', group: 'View' },
      { keys: 'R', what: 'two', context: 'editor', group: 'View' }
    ])
    expect(clashes).toEqual(['editor:R'])
  })

  it('a key that is the same in different contexts is not a clash', () => {
    expect(duplicateShortcutKeys([{ keys: 'Esc', what: 'a', context: 'editor', group: 'Tools' }, { keys: 'Esc', what: 'b', context: 'viewer', group: 'Navigation' }])).toEqual([])
  })

  it('the Markdown table has one row per shortcut', () => {
    const rows = shortcutsMarkdown().split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| Key') && !l.startsWith('| ---'))
    expect(rows).toHaveLength(SPACE_SHORTCUTS.length)
  })

  it('every tool of the panel has its own key, and the sheet lists it', () => {
    const tools = ['select', 'simplespace-block', 'simplespace-square', 'simplespace-note', 'simplespace-connection', 'simplespace-arrow', 'image']
    const keys = tools.map(toolKeyOf)
    expect(keys).toEqual(['Q', 'E', 'F', 'T', 'C', 'X', 'G'])
    expect(new Set(Object.values(TOOL_KEYS)).size).toBe(Object.keys(TOOL_KEYS).length)
    const sheet = SPACE_SHORTCUTS.filter((s) => s.group === 'Tools' && s.context !== 'viewer').flatMap((s) => s.keys.split(' / '))
    for (const k of keys) expect(sheet, k).toContain(k)
    // No tool key is taken by another shortcut of the editor (walking, R, Tab...).
    const others = SPACE_SHORTCUTS.filter((s) => s.group !== 'Tools' && s.context !== 'viewer').flatMap((s) => s.keys.split(/[ /+]+/))
    for (const k of keys) expect(others, k).not.toContain(k)
  })

  it('every section of the sheet has keys', () => {
    for (const group of SHORTCUT_GROUPS) expect(SPACE_SHORTCUTS.some((s) => s.group === group)).toBe(true)
  })

  it('a key is split into pills and what goes between them', () => {
    const text = (keys: string): string => keyParts(keys).map((p) => (p.kind === 'key' ? `[${p.text}]` : p.text)).join(' ')
    expect(text('Ctrl/Cmd+Enter')).toBe('[Ctrl/Cmd] + [Enter]')
    expect(text('W A S D')).toBe('[W] [A] [S] [D]')
    expect(text('Alt+W A S D')).toBe('[Alt] + [W] [A] [S] [D]')
    expect(text('Backspace / Esc')).toBe('[Backspace] / [Esc]')
    expect(text('Shift+E/F/C/X')).toBe('[Shift] + [E/F/C/X]')
    expect(text('Double-click a tool')).toBe('[Double-click] a tool')
  })
})
