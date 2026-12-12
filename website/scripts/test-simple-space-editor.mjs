// Browser checks of the Simple Space editor pages (/simple-space/editor/, /es/simple-space/editor/)
// through the Chrome DevTools Protocol (no extra dependencies). Needs the full build (`npm run
// build`, which includes the web app), `astro preview` and a Chrome with a debugging port:
//
//   node scripts/test-simple-space-editor.mjs [site=http://127.0.0.1:4330] [devtools=http://127.0.0.1:9222]
//
// Checks: the page starts on a blank Simple Space with no script error or blocked resource; the
// trial notice closes and stays closed for the visit; the small-screen notice shows under 900 px
// only and fits a phone; a block drawn and typed into is saved as a real .ssp (a download: the
// space came from the site); that file opens again through the upload fallback of Firefox and Safari; the example
// opens with ?open=.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SITE = process.argv[2] ?? 'http://127.0.0.1:4330'
const DEVTOOLS = process.argv[3] ?? 'http://127.0.0.1:9222'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures++
}

/** The browser-level connection: each tab gets a context of its own (no storage shared between runs). */
const browser = await (async () => {
  const { webSocketDebuggerUrl } = await (await fetch(`${DEVTOOLS}/json/version`)).json()
  const ws = new WebSocket(webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  let id = 0
  const pending = new Map()
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pending.has(d.id)) {
      pending.get(d.id)(d)
      pending.delete(d.id)
    }
  }
  const send = (method, params = {}) =>
    new Promise((res) => {
      const i = ++id
      pending.set(i, res)
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  return { send, close: () => ws.close() }
})()

async function openTab({ firefoxLike = false, downloadPath } = {}) {
  const context = (await browser.send('Target.createBrowserContext', { disposeOnDetach: true })).result.browserContextId
  if (downloadPath) await browser.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath, browserContextId: context })
  const { targetId } = (await browser.send('Target.createTarget', { url: 'about:blank', browserContextId: context })).result
  const target = (await (await fetch(`${DEVTOOLS}/json/list`)).json()).find((t) => t.id === targetId)
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  let id = 0
  const pending = new Map()
  const problems = []
  let chooseFile = null
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.id && pending.has(d.id)) {
      pending.get(d.id)(d)
      pending.delete(d.id)
    }
    if (d.method === 'Runtime.exceptionThrown') problems.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text)
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') problems.push(d.params.entry.text)
    if (d.method === 'Page.fileChooserOpened' && chooseFile) {
      ws.send(JSON.stringify({ id: ++id, method: 'DOM.setFileInputFiles', params: { backendNodeId: d.params.backendNodeId, files: [chooseFile] } }))
      chooseFile = null
    }
  }
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id
      pending.set(i, res)
      ws.send(JSON.stringify({ id: i, method, params }))
      setTimeout(() => pending.has(i) && rej(new Error(`${method} timed out`)), 15000)
    })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.result.exceptionDetails) throw new Error(`${expression}: ${r.result.exceptionDetails.text}`)
    return r.result.result.value
  }
  const waitFor = async (expression, ms = 8000) => {
    for (let t = 0; t < ms; t += 100) {
      if (await evaluate(expression).catch(() => false)) return true
      await sleep(100)
    }
    return false
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Log.enable')
  if (firefoxLike) {
    // No File System Access API, as in Firefox and Safari: files are uploaded and downloaded.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete window.showOpenFilePicker; delete window.showSaveFilePicker; delete window.showDirectoryPicker' })
    await send('Page.setInterceptFileChooserDialog', { enabled: true })
  }
  const go = async (path) => {
    await send('Page.navigate', { url: SITE + path })
    await waitFor(`document.readyState === 'complete'`)
    await sleep(500)
  }
  const size = (width, height, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', ...extra })
  const click = async (x, y) => {
    await mouse('mouseMoved', x, y)
    await mouse('mousePressed', x, y, { clickCount: 1, buttons: 1 })
    await mouse('mouseReleased', x, y, { clickCount: 1 })
  }
  const drag = async (x1, y1, x2, y2) => {
    await mouse('mouseMoved', x1, y1)
    await mouse('mousePressed', x1, y1, { clickCount: 1, buttons: 1 })
    for (let i = 1; i <= 10; i++) await mouse('mouseMoved', x1 + ((x2 - x1) * i) / 10, y1 + ((y2 - y1) * i) / 10, { buttons: 1, button: 'left' })
    await mouse('mouseReleased', x2, y2, { clickCount: 1 })
  }
  const mac = await evaluate(`/mac/i.test(navigator.userAgentData?.platform || navigator.platform)`)
  const key = async (key, code, { command = false, text } = {}) => {
    const modifiers = command ? (mac ? 4 : 2) : 0
    await send('Input.dispatchKeyEvent', { type: command ? 'rawKeyDown' : 'keyDown', key, code, modifiers, text: command ? undefined : text, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : undefined })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers })
  }
  const rect = (selector) => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height } })()`)
  return {
    send, evaluate, waitFor, go, size, click, drag, key, rect, problems,
    choose: (file) => (chooseFile = file),
    close: async () => {
      ws.close()
      await browser.send('Target.disposeBrowserContext', { browserContextId: context })
    }
  }
}

const appText = `document.getElementById('root')?.textContent ?? ''`
const shown = (name) => `(() => { const n = document.querySelector('[data-notice="${name}"]'); return !!n && getComputedStyle(n).display !== 'none' })()`
const noticesFit = `[...document.querySelectorAll('[data-notice]')].filter((n) => getComputedStyle(n).display !== 'none').every((n) => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth })`

// 1. Both pages: a blank space, the notices, no errors.
for (const lang of ['en', 'es']) {
  const path = lang === 'es' ? '/es/simple-space/editor/' : '/simple-space/editor/'
  const space = lang === 'es' ? 'Mi espacio' : 'My space'
  const tab = await openTab()
  try {
    await tab.size(1400, 900)
    await tab.go(path)
    check(await tab.waitFor(`(${appText}).includes(${JSON.stringify(space)})`), `${lang}: the editor starts on the blank space "${space}"`)
    check(await tab.evaluate(shown('trial')), `${lang}: the trial notice shows`)
    check(await tab.evaluate(`!!document.querySelector('[data-notice="trial"] a[href$="/download/"]')`), `${lang}: the trial notice links to the download`)
    check(!(await tab.evaluate(shown('narrow'))), `${lang}: no small-screen notice at 1400 px`)
    const x = await tab.rect('[data-notice="trial"] [data-close]')
    await tab.click(x.x, x.y)
    check(!(await tab.evaluate(shown('trial'))), `${lang}: its X closes the trial notice`)
    await tab.go(path)
    await tab.waitFor(`(${appText}).includes(${JSON.stringify(space)})`)
    check(!(await tab.evaluate(shown('trial'))), `${lang}: the trial notice stays closed for the visit`)
    await tab.size(390, 844, true)
    await tab.go(path)
    await tab.waitFor(`(${appText}).length > 0`)
    check(await tab.evaluate(shown('narrow')), `${lang}: under 900 px a notice says it works best on a desktop`)
    // The app itself needs about 500 px (it scrolls sideways on a phone, as /app/ does); the
    // notices fit the screen.
    check(await tab.evaluate(noticesFit), `${lang}: the notices fit a 390 px screen`)
    check(tab.problems.length === 0, `${lang}: no script error or blocked resource${tab.problems.length ? `: ${tab.problems.join(' | ')}` : ''}`)
  } finally {
    await tab.close()
  }
  // A new visit shows the trial notice again.
  const fresh = await openTab()
  try {
    await fresh.size(1400, 900)
    await fresh.go(path)
    check(await fresh.evaluate(shown('trial')), `${lang}: a new visit shows the trial notice again`)
  } finally {
    await fresh.close()
  }
}

// 2. Draw a block, type into it, save; open that file again without the File System Access API.
const downloads = mkdtempSync(join(tmpdir(), 'openuml-editor-'))
try {
  const text = 'Sunflowers' // one word: the canvas lays words out in separate lines
  const tab = await openTab({ downloadPath: downloads })
  try {
    await tab.size(1400, 900)
    await tab.go('/simple-space/editor/')
    await tab.waitFor(`(${appText}).includes('My space')`)
    await tab.click(700, 400) // focus the canvas
    await tab.key('e', 'KeyE', { text: 'e' }) // Rounded block
    await tab.drag(600, 300, 820, 430)
    await tab.send('Input.insertText', { text })
    await tab.key('Escape', 'Escape')
    check(await tab.waitFor(`(${appText}).includes(${JSON.stringify(text)})`, 3000), 'a block drawn on the canvas holds the typed text')
    await tab.key('s', 'KeyS', { command: true })
    const saved = join(downloads, 'my-space.ssp')
    for (let t = 0; t < 80 && !existsSync(saved); t++) await sleep(100)
    check(existsSync(saved), `saving downloads my-space.ssp (${readdirSync(downloads).join(', ') || 'nothing'})`)
    if (existsSync(saved)) {
      const entries = execFileSync('unzip', ['-Z1', saved], { encoding: 'utf8' }).split('\n').filter(Boolean)
      const model = execFileSync('unzip', ['-p', saved, 'model.json'], { encoding: 'utf8' })
      check(entries.includes('manifest.json') && entries.includes('model.json'), 'the saved file is a .ssp container (manifest.json, model.json)')
      check(model.includes(text) && model.includes('SimpleSpaceBlock'), 'the saved model has the block and its text')
    }
    check(tab.problems.length === 0, `no script error while editing and saving${tab.problems.length ? `: ${tab.problems.join(' | ')}` : ''}`)
  } finally {
    await tab.close()
  }

  const firefox = await openTab({ firefoxLike: true })
  try {
    await firefox.size(1400, 900)
    await firefox.go('/simple-space/editor/')
    await firefox.waitFor(`(${appText}).includes('My space')`)
    check(!(await firefox.evaluate(`'showOpenFilePicker' in window`)), 'without the File System Access API (as in Firefox and Safari)')
    firefox.choose(join(downloads, 'my-space.ssp'))
    await firefox.click(700, 400)
    await firefox.key('o', 'KeyO', { command: true })
    check(await firefox.waitFor(`(${appText}).includes(${JSON.stringify(text)})`), 'the saved .ssp opens again from an upload, with the typed block')
    await firefox.go('/simple-space/editor/?open=/simple-space/community-garden.ssp')
    check(await firefox.waitFor(`(${appText}).includes('Community garden')`), '?open= opens the example of the site')
    await firefox.go('/simple-space/editor/?open=https://example.com/x.ssp')
    check(await firefox.waitFor(`(${appText}).includes('My space')`), '?open= with another site is ignored: the blank space opens')
    check(firefox.problems.length === 0, `no script error while opening${firefox.problems.length ? `: ${firefox.problems.join(' | ')}` : ''}`)
  } finally {
    await firefox.close()
  }
} finally {
  rmSync(downloads, { recursive: true, force: true })
}

browser.close()
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
