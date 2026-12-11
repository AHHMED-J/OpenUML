/** Project file kinds shared by the main process and the renderer. */

/** The Simple Space file: a ZIP container (`.ssp`). `.mdj` is the plain JSON project file. */
export const SIMPLE_SPACE_EXTENSION = '.ssp'
/** Every extension a project file may carry. */
export const PROJECT_EXTENSIONS: readonly string[] = ['.mdj', SIMPLE_SPACE_EXTENSION]

/** True for a path that names a Simple Space file (by its extension, in any case). */
export function isSimpleSpacePath(path: string): boolean {
  return path.toLowerCase().endsWith(SIMPLE_SPACE_EXTENSION)
}
