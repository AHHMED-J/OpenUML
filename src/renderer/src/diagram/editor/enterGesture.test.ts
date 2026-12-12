import { describe, expect, it } from 'vitest'
import { isAfterEnterGesture, markEnterGesture } from './enterGesture'

describe('the Ctrl+click enter gesture', () => {
  it('ignores the context-menu event that follows a click that entered a block', () => {
    markEnterGesture(1000)
    expect(isAfterEnterGesture(1100)).toBe(true)
    expect(isAfterEnterGesture(1399)).toBe(true)
  })

  it('lets a later context menu through', () => {
    markEnterGesture(1000)
    expect(isAfterEnterGesture(1400)).toBe(false)
  })
})
