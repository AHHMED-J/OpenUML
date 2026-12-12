/** Pictures in Simple Space blocks: kept in the file as data URLs, so a space is still one file. */

/** Largest picture accepted, in bytes of the file (the data URL is a third larger). */
export const MAX_IMAGE_BYTES = 1_500_000

const DATA_URL = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/

/** The picture of a block when it is a plain raster data URL, else null (nothing else reaches the SVG). */
export function imageOf(value: unknown): string | null {
  return typeof value === 'string' && DATA_URL.test(value) ? value : null
}
