/**
 * Ctrl+click on macOS opens the context menu too. After a click that entered a block, the menu
 * event that follows is ignored, so the entered diagram is not covered by the canvas menu.
 */
let enteredAt = Number.NEGATIVE_INFINITY
const WINDOW_MS = 400

export function markEnterGesture(now: number = Date.now()): void {
  enteredAt = now
}

export function isAfterEnterGesture(now: number = Date.now()): boolean {
  return now - enteredAt < WINDOW_MS
}
