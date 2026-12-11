/**
 * The Simple Space file (`.ssp`): a ZIP container (see `zip.ts`) with the project and its pictures.
 *
 *   manifest.json   { "format": "openuml-simplespace", "formatVersion": 1, "model": "model.json",
 *                     "images": [{ "name": "images/<sha256>.webp", "sha256": "<hex>", "bytes": n }] }
 *   model.json      the same project JSON as a `.mdj` file, except that each picture is a file name
 *   images/*        the pictures as files (WebP when the renderer can encode it), named by their SHA-256
 *
 * A picture used by several blocks is stored once. Opening restores each picture as the data URL the
 * model already uses, so the rest of the application does not change. A `.mdj` file keeps opening
 * as before (its pictures stay inline); saving it as `.ssp` moves them into files.
 */
import { readZip, writeZip, ZipError, type ZipEntries } from './zip'

export { SIMPLE_SPACE_EXTENSION, isSimpleSpacePath } from '../../../shared/projectFiles'
const SIMPLE_SPACE_FORMAT = 'openuml-simplespace'
/** The version this build writes. A larger version is refused ("saved by a newer OpenUML"). */
export const SIMPLE_SPACE_FORMAT_VERSION = 1

const MODEL = 'model.json'
const MANIFEST = 'manifest.json'
const DATA_URL = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/
const IMAGE_NAME = /^images\/([0-9a-f]{64})\.(png|jpeg|webp|gif)$/

/** A picture as stored: its bytes and the extension (its type) the file name carries. */
export interface EncodedImage {
  readonly bytes: Uint8Array
  readonly ext: 'png' | 'jpeg' | 'webp' | 'gif'
}

/** The file is newer than this build understands: the message asks the user to update OpenUML. */
export class NewerFormatError extends Error {}
/** The file is damaged or does not match its manifest. */
export class CorruptFileError extends Error {}

/**
 * Packs the project JSON (as `.mdj` text) into a `.ssp` file. `encode` turns each picture into the
 * bytes stored (the renderer converts to WebP); the default keeps the picture as it is.
 */
export async function packSimpleSpace(
  projectJson: string,
  encode: (dataUrl: string, ext: EncodedImage['ext']) => Promise<EncodedImage> = keepImage
): Promise<Uint8Array> {
  const model = JSON.parse(projectJson) as unknown
  const files: Record<string, Uint8Array> = {}
  const images: Array<{ name: string; sha256: string; bytes: number }> = []
  const seen = new Map<string, string>() // data URL -> file name
  const replaced = await replacePictures(model, async (dataUrl) => {
    const known = seen.get(dataUrl)
    if (known) return known
    const type = DATA_URL.exec(dataUrl)?.[1] as EncodedImage['ext'] | undefined
    if (!type) throw new CorruptFileError('a picture has an unknown type')
    const encoded = await encode(dataUrl, type)
    const sha256 = await sha256Hex(encoded.bytes)
    const name = `images/${sha256}.${encoded.ext}`
    if (!files[name]) {
      files[name] = encoded.bytes
      images.push({ name, sha256, bytes: encoded.bytes.length })
    }
    seen.set(dataUrl, name)
    return name
  })
  const manifest = { format: SIMPLE_SPACE_FORMAT, formatVersion: SIMPLE_SPACE_FORMAT_VERSION, model: MODEL, images }
  const entries: ZipEntries = {
    ...files,
    [MANIFEST]: new TextEncoder().encode(JSON.stringify(manifest, null, 2)),
    [MODEL]: new TextEncoder().encode(JSON.stringify(replaced))
  }
  return writeZip(entries)
}

/** Reads a `.ssp` file and returns the project JSON text (the same text a `.mdj` file holds). */
export async function unpackSimpleSpace(bytes: Uint8Array): Promise<string> {
  let entries: ZipEntries
  try {
    entries = readZip(bytes)
  } catch (err) {
    if (err instanceof ZipError) throw new CorruptFileError(err.message)
    throw err
  }
  const manifest = parseManifest(entries[MANIFEST])
  if (manifest.formatVersion > SIMPLE_SPACE_FORMAT_VERSION) throw new NewerFormatError(`format version ${manifest.formatVersion}`)
  const modelBytes = entries[MODEL]
  if (!modelBytes) throw new CorruptFileError('the model is missing')
  const known = new Map<string, { bytes: Uint8Array; ext: string }>()
  for (const image of manifest.images) {
    const data = entries[image.name]
    if (!data) throw new CorruptFileError(`the picture ${image.name} is missing`)
    if (data.length !== image.bytes || (await sha256Hex(data)) !== image.sha256) throw new CorruptFileError(`the picture ${image.name} does not match`)
    const match = IMAGE_NAME.exec(image.name)
    if (!match) throw new CorruptFileError(`${image.name} is not a picture file`)
    known.set(image.name, { bytes: data, ext: match[2]! })
  }
  let model: unknown
  try {
    model = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(modelBytes))
  } catch {
    throw new CorruptFileError('the model is not valid JSON')
  }
  const restored = await replacePictures(model, async (name) => {
    const image = known.get(name)
    if (!image) throw new CorruptFileError(`the picture ${name} is not in the file`)
    return `data:image/${image.ext};base64,${base64Of(image.bytes)}`
  }, (value) => IMAGE_NAME.test(value))
  return JSON.stringify(restored)
}

/**
 * Replaces every `image` string of the JSON tree that `matches` (by default: an inline picture) with
 * `replace(value)`. Only the `image` key is looked at, so no other text changes.
 */
async function replacePictures(
  node: unknown,
  replace: (value: string) => Promise<string>,
  matches: (value: string) => boolean = (value) => DATA_URL.test(value)
): Promise<unknown> {
  if (Array.isArray(node)) {
    const out: unknown[] = []
    for (const item of node) out.push(await replacePictures(item, replace, matches))
    return out
  }
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(node)) {
      out[key] = key === 'image' && typeof value === 'string' && matches(value) ? await replace(value) : await replacePictures(value, replace, matches)
    }
    return out
  }
  return node
}

interface Manifest {
  readonly formatVersion: number
  readonly images: ReadonlyArray<{ name: string; sha256: string; bytes: number }>
}

function parseManifest(bytes: Uint8Array | undefined): Manifest {
  if (!bytes) throw new CorruptFileError('the manifest is missing')
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new CorruptFileError('the manifest is not valid JSON')
  }
  const m = raw as Partial<Manifest> & { format?: unknown }
  if (m.format !== SIMPLE_SPACE_FORMAT) throw new CorruptFileError('this is not an OpenUML Simple Space file')
  if (typeof m.formatVersion !== 'number' || !Number.isInteger(m.formatVersion) || m.formatVersion < 1) {
    throw new CorruptFileError('the format version is missing')
  }
  if (!Array.isArray(m.images)) throw new CorruptFileError('the picture list is missing')
  for (const image of m.images) {
    if (typeof image?.name !== 'string' || typeof image.sha256 !== 'string' || !Number.isInteger(image.bytes)) {
      throw new CorruptFileError('the picture list is damaged')
    }
  }
  return { formatVersion: m.formatVersion, images: m.images }
}

/** The picture as it is: its bytes from the data URL, with its own type. */
export const keepImage = async (dataUrl: string, ext: EncodedImage['ext']): Promise<EncodedImage> => ({ bytes: decodeBase64(dataUrl.slice(dataUrl.indexOf(',') + 1)), ext })

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Bytes from base64 text (as the bridge sends binary data). */
export function decodeBase64(text: string): Uint8Array {
  const binary = atob(text)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

/** Base64 text of `bytes` (as the bridge sends binary data). */
export function base64Of(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
