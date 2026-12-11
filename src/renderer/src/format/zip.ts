/**
 * A minimal ZIP container: stored entries only (no compression), with CRC-32 checks. Used by the
 * Simple Space file (`.ssp`), whose images are already compressed. Any ZIP tool can open the result.
 *
 * Writing puts every entry under a fixed date, so the same content always gives the same bytes.
 * Reading refuses anything it does not understand: compressed entries, encryption, ZIP64, unsafe
 * names, sizes that do not match the headers, and entries that do not check out by CRC.
 */

export class ZipError extends Error {}

export interface ZipEntries {
  readonly [name: string]: Uint8Array
}

/** Largest total of uncompressed entry bytes read (512 MiB): keeps a hostile file from exhausting memory. */
const MAX_ZIP_BYTES = 512 * 1024 * 1024
const MAX_ENTRIES = 10_000
const LOCAL_SIG = 0x04034b50
const CENTRAL_SIG = 0x02014b50
const EOCD_SIG = 0x06054b50
const UTF8_FLAG = 0x0800
const DOS_DATE = 0x0021 // 1980-01-01
const DOS_TIME = 0

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ (data[i] ?? 0)) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** A name is a relative, forward-slashed path with no empty, `.` or `..` parts. */
function isSafeEntryName(name: string): boolean {
  if (name.length === 0 || name.length > 512 || name.startsWith('/') || name.includes('\\') || name.includes('\0')) return false
  return name.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
}

/** Writes `entries` as a ZIP file. Names are sorted so the output is the same for the same content. */
export function writeZip(entries: ZipEntries): Uint8Array {
  const names = Object.keys(entries).sort()
  if (names.length > MAX_ENTRIES) throw new ZipError('too many entries')
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const name of names) {
    if (!isSafeEntryName(name)) throw new ZipError(`unsafe entry name: ${name}`)
    const nameBytes = encoder.encode(name)
    const data = entries[name]!
    const crc = crc32(data)
    const local = header(30, [
      [LOCAL_SIG, 4], [20, 2], [UTF8_FLAG, 2], [0, 2], [DOS_TIME, 2], [DOS_DATE, 2], [crc, 4],
      [data.length, 4], [data.length, 4], [nameBytes.length, 2], [0, 2]
    ])
    parts.push(local, nameBytes, data)
    const dir = header(46, [
      [CENTRAL_SIG, 4], [20, 2], [20, 2], [UTF8_FLAG, 2], [0, 2], [DOS_TIME, 2], [DOS_DATE, 2], [crc, 4],
      [data.length, 4], [data.length, 4], [nameBytes.length, 2], [0, 2], [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]
    ])
    central.push(dir, nameBytes)
    offset += local.length + nameBytes.length + data.length
  }
  const centralSize = central.reduce((n, p) => n + p.length, 0)
  const end = header(22, [[EOCD_SIG, 4], [0, 2], [0, 2], [names.length, 2], [names.length, 2], [centralSize, 4], [offset, 4], [0, 2]])
  return concat([...parts, ...central, end])
}

/** Reads a ZIP file into its entries. Throws `ZipError` for anything it cannot read safely. */
export function readZip(bytes: Uint8Array): ZipEntries {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const eocd = findEocd(view, bytes.length)
  const count = view.getUint16(eocd + 10, true)
  const centralSize = view.getUint32(eocd + 12, true)
  const centralOffset = view.getUint32(eocd + 16, true)
  if (count > MAX_ENTRIES) throw new ZipError('too many entries')
  if (view.getUint16(eocd + 8, true) !== count) throw new ZipError('multi-disk archives are not supported')
  if (centralOffset + centralSize > eocd || centralOffset > bytes.length) throw new ZipError('the central directory is out of bounds')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const out: Record<string, Uint8Array> = {}
  let at = centralOffset
  let total = 0
  for (let i = 0; i < count; i++) {
    if (at + 46 > eocd || view.getUint32(at, true) !== CENTRAL_SIG) throw new ZipError('the central directory is damaged')
    const flags = view.getUint16(at + 8, true)
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const localOffset = view.getUint32(at + 42, true)
    const nameStart = at + 46
    if (nameStart + nameLength > eocd) throw new ZipError('the central directory is damaged')
    if (flags & 0x0001) throw new ZipError('encrypted entries are not supported')
    if (method !== 0) throw new ZipError('compressed entries are not supported')
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength))
    if (!isSafeEntryName(name)) throw new ZipError(`unsafe entry name: ${name}`)
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== LOCAL_SIG) throw new ZipError(`${name}: the local header is damaged`)
    const localNameLength = view.getUint16(localOffset + 26, true)
    const localExtraLength = view.getUint16(localOffset + 28, true)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    if (dataStart + size > bytes.length) throw new ZipError(`${name}: the entry is truncated`)
    total += size
    if (total > MAX_ZIP_BYTES) throw new ZipError('the archive is too large')
    const data = bytes.slice(dataStart, dataStart + size)
    if (crc32(data) !== crc) throw new ZipError(`${name}: the checksum does not match`)
    if (Object.prototype.hasOwnProperty.call(out, name)) throw new ZipError(`duplicate entry: ${name}`)
    out[name] = data
    at = nameStart + nameLength + extraLength + commentLength
  }
  return out
}

function findEocd(view: DataView, length: number): number {
  const lowest = Math.max(0, length - 22 - 0xffff)
  for (let at = length - 22; at >= lowest; at--) {
    if (view.getUint32(at, true) === EOCD_SIG) return at
  }
  throw new ZipError('not a ZIP archive')
}

/** A header of `size` bytes whose fields are (value, byteCount) pairs, little-endian. */
function header(size: number, fields: ReadonlyArray<readonly [number, number]>): Uint8Array {
  const buf = new Uint8Array(size)
  const view = new DataView(buf.buffer)
  let at = 0
  for (const [value, width] of fields) {
    if (width === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value >>> 0, true)
    at += width
  }
  return buf
}

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}
