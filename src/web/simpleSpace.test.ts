/**
 * Simple Space files (.ssp, a binary container) in the web build: opened and saved through the
 * browser with and without the File System Access API, reopened after a reload, and the file the
 * Simple Space editor page of the site opens at start.
 */
import { describe, expect, it } from 'vitest'
import { createDiagram, createNode, ModelEngine } from '../renderer/src/commands'
import { ensureNotations } from '../renderer/src/diagram/notations'
import { readMdj, writeMdj } from '../renderer/src/format/mdj'
import { packSimpleSpace, unpackSimpleSpace } from '../renderer/src/format/simpleSpaceFile'
import { createDefaultProject, Repository, type Diagram, type Elem } from '../renderer/src/model'
import { innerDiagramOf } from '../renderer/src/model/factories-simplespace'
import { base64ToBytes, createWebBridge } from './bridge'
import { bytesToBase64, WebFiles, type BrowserFileAccess, type FileHandleLike } from './files'
import { fetchStartupFile, startupFilePath } from './startup'
import { memoryStore, type KeyValueStore } from './store'

const SSP = [{ name: 'OpenUML Simple Space', extensions: ['ssp'] }]

/** A Simple Space project with a block that holds a block, as the text the app saves. */
function spaceText(title = 'Garden'): string {
  ensureNotations()
  const repository = new Repository(createDefaultProject())
  const engine = new ModelEngine(repository)
  const diagram = createDiagram(engine, 'SimpleSpaceDiagram', repository.project as Elem).diagram as Diagram
  const outer = createNode(engine, { kind: 'SimpleSpaceBlock', diagram, left: 0, top: 0, width: 160, height: 90 }).view
  engine.transact('name', (b) => b.set(outer?.model as Elem, 'name', title))
  const inner = innerDiagramOf(outer?.model as Elem) as Diagram
  createNode(engine, { kind: 'SimpleSpaceBlock', diagram: inner, left: 10, top: 10, width: 120, height: 60 })
  return writeMdj(repository.project as Elem)
}

const blocks = (text: string): string[] =>
  [...readMdj(text).repository.elements()].filter((e) => e._type === 'SimpleSpaceBlock').map((e) => String(e['name'] ?? ''))

/** A binary file on a fake disk, with the File System Access handle methods the app uses. */
function diskFile(name: string, bytes: Uint8Array = new Uint8Array()): FileHandleLike & { bytes: Uint8Array } {
  const file = {
    name,
    bytes,
    getFile: async () => ({ text: async () => new TextDecoder().decode(file.bytes), arrayBuffer: async () => file.bytes.slice().buffer as ArrayBuffer }),
    createWritable: async () => {
      let next: Blob | string = ''
      return {
        write: async (data: Blob | string) => void (next = data),
        close: async () => void (file.bytes = typeof next === 'string' ? new TextEncoder().encode(next) : new Uint8Array(await next.arrayBuffer()))
      }
    },
    isSameEntry: async (other: FileHandleLike) => other === file
  }
  return file
}

interface Downloads {
  downloads: Array<{ name: string; bytes: Uint8Array }>
}

/** Firefox or Safari: an upload input and downloads. */
function plainBrowser(upload: { name: string; bytes: Uint8Array } | null): BrowserFileAccess & Downloads {
  const downloads: Downloads['downloads'] = []
  return {
    downloads,
    uploadFile: async () => upload && { name: upload.name, text: '', bytes: upload.bytes },
    askFileName: async (name) => name,
    download: (name, data) => void data.arrayBuffer().then((b) => downloads.push({ name, bytes: new Uint8Array(b) }))
  }
}

/** Chrome or Edge: the pickers return the given handles. */
function fsaBrowser(open: FileHandleLike | null, save: FileHandleLike | null = null): BrowserFileAccess & Downloads {
  return { ...plainBrowser(null), openFilePicker: async () => open, saveFilePicker: async () => save }
}

function bridgeFor(files: WebFiles, store: KeyValueStore, startupFile?: () => Promise<string | null>) {
  return createWebBridge({
    version: '0.0.0',
    platform: 'darwin',
    files,
    store,
    showMessageBox: async () => 0,
    makePdf: async () => new Blob(),
    edit: () => undefined,
    openUrl: () => undefined,
    setTitle: () => undefined,
    startupFile
  })
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('Simple Space files in the browser, with the File System Access API', () => {
  it('opens a .ssp, saves a change in place and reopens it after a reload', async () => {
    const store = memoryStore()
    const disk = diskFile('Garden.ssp', await packSimpleSpace(spaceText('Garden')))
    const bridge = bridgeFor(new WebFiles(fsaBrowser(disk), store), store)

    const opened = await bridge.openProjectFile(SSP)
    expect(opened?.format).toBe('binary')
    expect(opened?.path).toMatch(/^file\/[a-z0-9]+\/Garden\.ssp$/)
    const text = await unpackSimpleSpace(base64ToBytes(opened?.format === 'binary' ? opened.base64 : ''))
    expect(blocks(text)).toContain('Garden')

    // The app saves a .ssp as base64 bytes: the file on disk is a real container again.
    const changed = spaceText('Orchard')
    await bridge.writeBinaryFile(opened?.path as string, bytesToBase64(await packSimpleSpace(changed)))
    expect(blocks(await unpackSimpleSpace(disk.bytes))).toContain('Orchard')

    // A new visit reads the same file again (Open Recent).
    const next = bridgeFor(new WebFiles(fsaBrowser(null), store), store)
    const again = await unpackSimpleSpace(base64ToBytes(await next.readProjectBytes(opened?.path as string)))
    expect(blocks(again)).toEqual(blocks(changed))
  })

  it('saves a new Simple Space as a .ssp through the save picker', async () => {
    const target = diskFile('Plan.ssp')
    const store = memoryStore()
    const files = new WebFiles(fsaBrowser(null, target), store)
    const bridge = bridgeFor(files, store)
    const path = await bridge.chooseSavePath('Untitled.ssp', SSP)
    await bridge.writeBinaryFile(path as string, bytesToBase64(await packSimpleSpace(spaceText('Plan'))))
    expect(blocks(await unpackSimpleSpace(target.bytes))).toContain('Plan')
  })
})

describe('Simple Space files in the browser, without the API (Firefox, Safari)', () => {
  it('opens an uploaded .ssp, saves it as a download and keeps that copy for Open Recent', async () => {
    const store = memoryStore()
    const browser = plainBrowser({ name: 'Garden.ssp', bytes: await packSimpleSpace(spaceText('Garden')) })
    const bridge = bridgeFor(new WebFiles(browser, store), store)

    const opened = await bridge.openProjectFile(SSP)
    expect(opened).toMatchObject({ path: 'copy/Garden.ssp', format: 'binary' })
    expect(bridge.savesInPlace?.('copy/Garden.ssp')).toBe(false)

    await bridge.writeBinaryFile('copy/Garden.ssp', bytesToBase64(await packSimpleSpace(spaceText('Orchard'))))
    await flush()
    expect(browser.downloads.map((d) => d.name)).toEqual(['Garden.ssp'])
    expect(blocks(await unpackSimpleSpace(browser.downloads[0]?.bytes as Uint8Array))).toContain('Orchard')

    // After a reload the kept copy is the saved one.
    const next = bridgeFor(new WebFiles(plainBrowser(null), store), store)
    expect(blocks(await unpackSimpleSpace(base64ToBytes(await next.readProjectBytes('copy/Garden.ssp'))))).toContain('Orchard')
  })

  it('says when a .ssp is not kept in this browser', async () => {
    const store = memoryStore()
    await expect(bridgeFor(new WebFiles(plainBrowser(null), store), store).readProjectBytes('copy/Missing.ssp')).rejects.toThrow()
  })

  it('keeps large files intact', () => {
    const bytes = new Uint8Array(200_000).map((_, i) => (i * 31) % 256)
    expect([...base64ToBytes(bytesToBase64(bytes))]).toEqual([...bytes])
  })
})

describe('the file the Simple Space editor page opens at start', () => {
  it('takes a .ssp or .mdj of the same site, from the query first, then the page', () => {
    expect(startupFilePath('', '/simple-space/My space.ssp')).toBe('/simple-space/My space.ssp')
    expect(startupFilePath('?open=/simple-space/garden.ssp', '/simple-space/new.ssp')).toBe('/simple-space/garden.ssp')
    expect(startupFilePath('?open=%2Fsimple-space%2Fa.mdj', null)).toBe('/simple-space/a.mdj')
    expect(startupFilePath('', null)).toBeNull()
  })

  it('ignores other sites, other kinds of file and paths that climb out', () => {
    for (const open of ['https://example.com/a.ssp', '//example.com/a.ssp', '/\\example.com/a.ssp', 'a.ssp', '/x/../a.ssp', '/a.ssp?x=1', '/a.html', 'javascript:alert(1)//.ssp']) {
      expect(startupFilePath(`?open=${encodeURIComponent(open)}`, null)).toBeNull()
    }
  })

  it('fetches it without credentials, keeps it as a copy and the app opens it from there', async () => {
    const store = memoryStore()
    const files = new WebFiles(plainBrowser(null), store)
    const container = await packSimpleSpace(spaceText('Start'))
    const asked: Array<{ url: string; credentials?: string }> = []
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      asked.push({ url, credentials: init?.credentials })
      return new Response(container.slice().buffer)
    }) as unknown as typeof fetch
    const bridge = bridgeFor(files, store, () => fetchStartupFile('/simple-space/My%20space.ssp', files, fakeFetch))

    const path = await bridge.takeStartupFile()
    expect(path).toBe('copy/My space.ssp')
    expect(asked).toEqual([{ url: '/simple-space/My%20space.ssp', credentials: 'omit' }])
    expect(blocks(await unpackSimpleSpace(base64ToBytes(await bridge.readProjectBytes(path as string))))).toContain('Start')
  })

  it('opens nothing at start without a file, and reports a missing one', async () => {
    const store = memoryStore()
    const files = new WebFiles(plainBrowser(null), store)
    expect(await bridgeFor(files, store).takeStartupFile()).toBeNull()
    const missing = (async () => new Response('', { status: 404 })) as unknown as typeof fetch
    await expect(fetchStartupFile('/simple-space/gone.ssp', files, missing)).rejects.toThrow(/404/)
  })
})
