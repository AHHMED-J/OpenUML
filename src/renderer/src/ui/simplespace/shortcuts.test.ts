import { describe, expect, it } from 'vitest'
import { duplicateShortcutKeys, shortcutsMarkdown, SPACE_SHORTCUTS } from './shortcuts'

describe('the Simple Space keys', () => {
  it('no key is used twice in the same context', () => {
    expect(duplicateShortcutKeys()).toEqual([])
  })

  it('a clash is reported: the same key in one context twice', () => {
    const clashes = duplicateShortcutKeys([
      { keys: 'R', what: 'one', context: 'both' },
      { keys: 'R', what: 'two', context: 'editor' }
    ])
    expect(clashes).toEqual(['editor:R'])
  })

  it('a key that is the same in different contexts is not a clash', () => {
    expect(duplicateShortcutKeys([{ keys: 'Esc', what: 'a', context: 'editor' }, { keys: 'Esc', what: 'b', context: 'viewer' }])).toEqual([])
  })

  it('the Markdown table has one row per shortcut', () => {
    const rows = shortcutsMarkdown().split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| Key') && !l.startsWith('| ---'))
    expect(rows).toHaveLength(SPACE_SHORTCUTS.length)
  })
})
