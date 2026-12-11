import { describe, it, expect } from 'vitest'
import { crc32, readZip, writeZip, ZipError } from './zip'

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
const text = (data: Uint8Array): string => new TextDecoder().decode(data)
/** Where `needle` first occurs in `hay` (-1 when it does not). */
function findBytes(hay: Uint8Array, needle: Uint8Array): number {
  for (let i = 0; i + needle.length <= hay.length; i++) {
    if (needle.every((b, k) => hay[i + k] === b)) return i
  }
  return -1
}

describe('the stored ZIP container', () => {
  it('reads back what it wrote, byte for byte', () => {
    const picture = new Uint8Array([0, 255, 128, 7, 0, 0, 1])
    const out = readZip(writeZip({ 'manifest.json': bytes('{"a":1}'), 'images/x.webp': picture }))
    expect(text(out['manifest.json']!)).toBe('{"a":1}')
    expect(Array.from(out['images/x.webp']!)).toEqual(Array.from(picture))
  })

  it('gives the same bytes for the same content', () => {
    const a = writeZip({ 'b.txt': bytes('2'), 'a.txt': bytes('1') })
    const b = writeZip({ 'a.txt': bytes('1'), 'b.txt': bytes('2') })
    expect(Array.from(a)).toEqual(Array.from(b))
  })

  it('matches the standard CRC-32 of "123456789"', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926)
  })

  it('refuses a changed byte (checksum)', () => {
    const file = writeZip({ 'a.txt': bytes('hello') })
    file[findBytes(file, bytes('hello'))] = 0x48 // 'H'
    expect(() => readZip(file)).toThrow(ZipError)
  })

  it('refuses a file that is not a ZIP, and a truncated one', () => {
    expect(() => readZip(bytes('not a zip at all, just text'))).toThrow(/not a ZIP/)
    const file = writeZip({ 'a.txt': bytes('hello world') })
    expect(() => readZip(file.subarray(0, file.length - 30))).toThrow(ZipError)
  })

  it('refuses unsafe names when writing and reading', () => {
    expect(() => writeZip({ '../evil': bytes('x') })).toThrow(/unsafe/)
    expect(() => writeZip({ '/abs': bytes('x') })).toThrow(/unsafe/)
    const file = writeZip({ 'aa/bb.txt': bytes('x') })
    // Turn the name into "../bb.txt": same length, so the header stays valid.
    // The name is in the local header and in the central directory: change both.
    const latin = String.fromCharCode(...file).replaceAll('aa/bb.txt', '../bb.txt')
    const changed = Uint8Array.from(latin, (c) => c.charCodeAt(0))
    expect(() => readZip(changed)).toThrow(/unsafe/)
  })
})
