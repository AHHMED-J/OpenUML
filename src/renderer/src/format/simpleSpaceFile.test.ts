import { describe, it, expect } from 'vitest'
import { writeZip, readZip } from './zip'
import {
  CorruptFileError,
  NewerFormatError,
  packSimpleSpace,
  SIMPLE_SPACE_FORMAT_VERSION,
  unpackSimpleSpace
} from './simpleSpaceFile'

const PNG_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9Qz3AAAAEgAJcHr1lRAAAAAElFTkSuQmCC'
const PNG_B = 'data:image/png;base64,AAECAwQFBgcICQoLDA0ODw=='

/** A small project in the shape of a `.mdj` file, with the Simple Space fields the file must keep. */
function projectJson(): string {
  return JSON.stringify({
    _type: 'Project',
    name: 'Mi espacio',
    ownedElements: [
      {
        _id: 'b1',
        _type: 'SimpleSpaceBlock',
        name: 'Fisio',
        body: 'Hola mundo',
        marks: '[{"field":"body","start":0,"end":4,"color":"#ffe066"}]',
        image: PNG_A,
        note: false,
        square: true,
        ownedElements: [{ _id: 'b2', _type: 'SimpleSpaceBlock', name: 'Dentro', image: PNG_A, body: '' }]
      },
      { _id: 'n1', _type: 'SimpleSpaceNote', body: 'Nota con "comillas" y acentos: ñ', image: '' },
      { _id: 'b3', _type: 'SimpleSpaceBlock', name: 'Otra', image: PNG_B, tailAnchor: 'on:l9' }
    ]
  })
}

describe('the Simple Space file', () => {
  it('opens to the same project it was saved from, with pictures and Simple Space fields kept', async () => {
    const text = projectJson()
    const file = await packSimpleSpace(text)
    expect(JSON.parse(await unpackSimpleSpace(file))).toEqual(JSON.parse(text))
  })

  it('stores each picture once, and the model holds file names instead of picture data', async () => {
    const file = await packSimpleSpace(projectJson())
    const entries = readZip(file)
    const pictures = Object.keys(entries).filter((n) => n.startsWith('images/'))
    expect(pictures).toHaveLength(2) // PNG_A is used by two blocks, PNG_B by one
    const model = new TextDecoder().decode(entries['model.json'])
    expect(model).not.toContain('base64')
    expect(model).toContain('images/')
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']))
    expect(manifest).toMatchObject({ format: 'openuml-simplespace', formatVersion: SIMPLE_SPACE_FORMAT_VERSION })
  })

  it('stores pictures as the encoder returns them (e.g. WebP), with the matching extension', async () => {
    const file = await packSimpleSpace(projectJson(), async (dataUrl) => ({
      bytes: new Uint8Array([82, 73, 70, 70, dataUrl.length % 256]),
      ext: 'webp'
    }))
    const names = Object.keys(readZip(file)).filter((n) => n.startsWith('images/'))
    expect(names.every((n) => n.endsWith('.webp'))).toBe(true)
    // The same content gives the same name (stable, so a picture is not duplicated).
    expect(JSON.parse(await unpackSimpleSpace(file)).ownedElements[0].image).toMatch(/^data:image\/webp;base64,/)
  })

  it('opens a .mdj project (pictures inline) and saves it as a .ssp that opens to the same project', async () => {
    const mdj = projectJson() // the text a .mdj file holds
    const ssp = await packSimpleSpace(mdj)
    expect(JSON.parse(await unpackSimpleSpace(ssp))).toEqual(JSON.parse(mdj))
  })

  it('refuses a file written by a newer format version', async () => {
    const newer = writeZip({
      'manifest.json': new TextEncoder().encode(JSON.stringify({ format: 'openuml-simplespace', formatVersion: SIMPLE_SPACE_FORMAT_VERSION + 1, model: 'model.json', images: [] })),
      'model.json': new TextEncoder().encode('{}')
    })
    await expect(unpackSimpleSpace(newer)).rejects.toBeInstanceOf(NewerFormatError)
  })

  it('refuses a damaged file with a clear error', async () => {
    await expect(unpackSimpleSpace(new TextEncoder().encode('plain text'))).rejects.toBeInstanceOf(CorruptFileError)
    const notOurs = writeZip({ 'manifest.json': new TextEncoder().encode('{"format":"other"}'), 'model.json': new TextEncoder().encode('{}') })
    await expect(unpackSimpleSpace(notOurs)).rejects.toThrow(/not an OpenUML Simple Space file/)
  })

  it('refuses a file whose picture is missing or does not match its checksum', async () => {
    const file = await packSimpleSpace(projectJson())
    const entries = { ...readZip(file) }
    const picture = Object.keys(entries).find((n) => n.startsWith('images/'))!
    const { [picture]: _gone, ...withoutPicture } = entries
    await expect(unpackSimpleSpace(writeZip(withoutPicture))).rejects.toThrow(/is missing/)
    await expect(unpackSimpleSpace(writeZip({ ...entries, [picture]: new Uint8Array([1, 2, 3]) }))).rejects.toBeInstanceOf(CorruptFileError)
  })
})
