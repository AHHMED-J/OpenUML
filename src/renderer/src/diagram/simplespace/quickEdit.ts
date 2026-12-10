/** Quick-edit syntax of Simple Space: a block's title is free text (no stereotype or visibility syntax). */
import { registerQuickEditSyntax } from '../editor/quickEditApply'

export const SIMPLESPACE_TITLE_SYNTAX = 'simpleSpaceTitle'

let registered = false

export function registerSimpleSpaceQuickEdit(): void {
  if (registered) return
  registered = true
  registerQuickEditSyntax(SIMPLESPACE_TITLE_SYNTAX, {
    hint: 'Title',
    parse: (text: string) => text.trim(),
    apply: (b, _repo, el, title) => b.set(el, 'name', title)
  })
}
