/**
 * Encodes the pictures of a Simple Space file as WebP, in the renderer (canvas). PNG and JPEG become WebP
 * at quality 0.92; GIF (it may be animated) and WebP are kept as they are. If the browser cannot encode
 * WebP, the picture is kept in its own type, so a save never fails for it.
 */
import { keepImage, type EncodedImage } from './simpleSpaceFile'

const WEBP_QUALITY = 0.92
const cache = new Map<string, Promise<EncodedImage>>()

export function encodeWebp(dataUrl: string, ext: EncodedImage['ext']): Promise<EncodedImage> {
  if (ext === 'gif' || ext === 'webp') return keepImage(dataUrl, ext)
  let encoded = cache.get(dataUrl)
  if (!encoded) {
    encoded = toWebp(dataUrl).then(
      (result) => result ?? keepImage(dataUrl, ext),
      () => keepImage(dataUrl, ext)
    )
    cache.set(dataUrl, encoded)
  }
  return encoded
}

async function toWebp(dataUrl: string): Promise<EncodedImage | null> {
  const image = await loadImage(dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context || canvas.width === 0 || canvas.height === 0) return null
  context.drawImage(image, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY))
  // Browsers without WebP encoding return a PNG instead: that is not what was asked for.
  if (!blob || blob.type !== 'image/webp') return null
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ext: 'webp' }
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('the picture cannot be decoded'))
    image.src = dataUrl
  })
}
