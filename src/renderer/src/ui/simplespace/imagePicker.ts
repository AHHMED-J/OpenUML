/**
 * The Image tool's file picker, opened from the keyboard (G) as well as from its button in the Tools panel. The panel
 * registers how to open it while it is shown.
 */
let opener: (() => void) | null = null

/** Registers the picker of the shown Tools panel (null when it goes away). */
export function setImagePicker(open: (() => void) | null): void {
  opener = open
}

/** Opens the picker; false when no Tools panel is shown. */
export function openImagePicker(): boolean {
  if (!opener) return false
  opener()
  return true
}
