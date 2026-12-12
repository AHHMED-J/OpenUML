/**
 * Pictures dropped or pasted onto a canvas: read from a file, made smaller when large (so a file with
 * many photos does not grow past what the file can hold), and returned as a data URL the file keeps.
 */

/** Largest picture a file keeps (the same limit as a picture inside a block). */
export const PICTURE_MAX_BYTES = 1_500_000

/** Longest side of a picture kept on the canvas, in pixels. */
const MAX_EDGE = 1024

/** Each try makes the picture smaller and more compressed until it fits `maxBytes`. */
const TRIES: ReadonlyArray<readonly [number, number]> = [
  [MAX_EDGE, 0.85],
  [768, 0.75],
  [512, 0.65]
]

export interface PreparedPicture {
  readonly url: string
  /** The picture's size before it was made smaller. */
  readonly width: number
  readonly height: number
}

/**
 * Reads an image file (or clipboard image) and returns it as a WebP data URL no larger than
 * `maxBytes` (about: the file size), or null when it is not a picture or cannot be made to fit.
 */
export async function preparePicture(file: Blob, maxBytes: number): Promise<PreparedPicture | null> {
  if (!file.type.startsWith('image/')) return null
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return null
  }
  try {
    for (const [edge, quality] of TRIES) {
      const k = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * k))
      canvas.height = Math.max(1, Math.round(bitmap.height * k))
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const url = canvas.toDataURL('image/webp', quality)
      // A data URL is about a third larger than the bytes it holds.
      if (url.startsWith('data:image/webp') && url.length * 0.75 <= maxBytes) return { url, width: bitmap.width, height: bitmap.height }
    }
    return null
  } finally {
    bitmap.close()
  }
}
