// Browser checks of the Simple Space parts of the site, in English and Spanish, through the Chrome
// DevTools Protocol (no extra dependencies).
//
//   npm run build && npx astro preview --port 4330
//   chrome --headless=new --remote-debugging-port=9222 about:blank
//   node scripts/test-simple-space.mjs [site=http://127.0.0.1:4330] [devtools=http://127.0.0.1:9222]
//
// Checks: the notice of the Simple Space page shows at once, closes with Escape and with its X,
// and shows again after a reload; the news bar of the home page (a bar on wide screens, an
// accordion on phones) and the header button lead to the page of their language; nothing scrolls
// sideways; the clips have a label and their GIF an alt text, and do not play with reduced motion.
const SITE = process.argv[2] ?? 'http://127.0.0.1:4330'
const DEVTOOLS = process.argv[3] ?? 'http://127.0.0.1:9222'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures++
}

async function openTab() {
  const target = await (await fetch(`${DEVTOOLS}/json/new?about:blank`, { method: 'PUT' })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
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
  const go = async (path) => {
    await send('Page.navigate', { url: SITE + path })
    for (let i = 0; i < 50; i++) {
      await sleep(100)
      if ((await evaluate('document.readyState')) === 'complete') break
    }
    await sleep(300)
  }
  const size = (width, height, mobile = false) =>
    send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
  const key = async (key, code, keyCode) => {
    const text = key === 'Enter' ? '\r' : undefined
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, text })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode })
  }
  await send('Page.enable')
  return { send, evaluate, go, size, key, close: () => send('Page.close').catch(() => {}) }
}

const noSideScroll = 'document.documentElement.scrollWidth <= document.documentElement.clientWidth'
const toastShown = `(() => { const t = document.querySelector('[data-space-toast]'); return !!t && !t.hidden && t.getBoundingClientRect().height > 0 })()`

for (const lang of ['en', 'es']) {
  const prefix = lang === 'es' ? '/es' : ''
  const page = `${prefix}/simple-space/`
  const tab = await openTab()
  try {
    // The page and its notice.
    await tab.size(1400, 900)
    await tab.go(page)
    check(await tab.evaluate(toastShown), `${lang}: the notice shows when the page opens`)
    const link = await tab.evaluate(`document.querySelector('[data-space-toast] a')?.getAttribute('href')`)
    const anchor = link && decodeURIComponent(link.slice(1))
    check(!!anchor && (await tab.evaluate(`!!document.getElementById(${JSON.stringify(anchor)})`)), `${lang}: the notice links to how it is used (${link})`)
    check(await tab.evaluate(`document.activeElement === document.body`), `${lang}: the notice does not take the focus`)
    await tab.key('Escape', 'Escape', 27)
    check(!(await tab.evaluate(toastShown)), `${lang}: Escape closes the notice`)
    await tab.go(page)
    check(await tab.evaluate(toastShown), `${lang}: the notice shows again after a reload`)
    await tab.evaluate(`document.querySelector('[data-space-toast-close]').focus()`)
    await tab.key('Enter', 'Enter', 13)
    check(!(await tab.evaluate(toastShown)), `${lang}: its X closes it from the keyboard`)
    check(await tab.evaluate(noSideScroll), `${lang}: the page does not scroll sideways at 1400 px`)

    // Clips: a label, an alt text, nothing playing with reduced motion.
    const clips = await tab.evaluate(`[...document.querySelectorAll('.space-clip-video')].map(v => ({ label: v.getAttribute('aria-label') ?? '', alt: v.querySelector('img')?.getAttribute('alt') ?? '' }))`)
    check(clips.length === 8 && clips.every((c) => c.label.length > 20 && c.alt === c.label), `${lang}: 8 clips, each with a label and a GIF alt text`)
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await tab.go(page)
    await tab.evaluate(`document.querySelector('.space-clip-video').scrollIntoView()`)
    await sleep(800)
    check(await tab.evaluate(`[...document.querySelectorAll('.space-clip-video')].every(v => v.paused && v.controls)`), `${lang}: with reduced motion no clip plays and each keeps its controls`)
    await tab.send('Emulation.setEmulatedMedia', { features: [] })

    // Header button.
    const button = await tab.evaluate(`document.querySelector('.space-button')?.getAttribute('href')`)
    check(button === page, `${lang}: the header button leads to ${page}`)

    // Home page: the news bar on wide screens.
    await tab.go(`${prefix}/`)
    const rail = await tab.evaluate(`(() => { const r = document.querySelector('.news-rail'); const b = r?.getBoundingClientRect(); return b && { left: b.left, width: b.width, visible: getComputedStyle(r).display !== 'none', href: r.querySelector('a')?.getAttribute('href'), text: r.querySelector('a')?.textContent.replace(/\\s+/g, ' ').trim(), main: document.querySelector('.main-frame').getBoundingClientRect().left + parseFloat(getComputedStyle(document.querySelector('.main-frame')).paddingInlineStart) } })()`)
    check(!!rail && rail.visible && rail.left === 0, `${lang}: the news bar is on the left of the home page`)
    check(!!rail && rail.main >= rail.width, `${lang}: the content starts after the news bar`)
    check(!!rail && rail.href === page && /^(NEW|NUEVO) · Simple Space /i.test(rail.text), `${lang}: the news bar has "${rail?.text}" leading to ${page}`)
    check(await tab.evaluate(noSideScroll), `${lang}: the home page does not scroll sideways at 1400 px`)

    // Home page on a phone: an accordion above the hero, nothing wider than the screen.
    await tab.size(390, 844, true)
    await tab.go(`${prefix}/`)
    const fold = await tab.evaluate(`(() => { const f = document.querySelector('.news-fold'); const h = document.querySelector('.hero'); return { railHidden: getComputedStyle(document.querySelector('.news-rail')).display === 'none', shown: getComputedStyle(f).display !== 'none', closed: !f.open, above: f.getBoundingClientRect().bottom <= h.getBoundingClientRect().top } })()`)
    check(fold.railHidden && fold.shown && fold.closed && fold.above, `${lang}: on a phone the news is a closed accordion above the hero`)
    await tab.evaluate(`document.querySelector('.news-fold summary').focus()`)
    await tab.key('Enter', 'Enter', 13)
    check(await tab.evaluate(`document.querySelector('.news-fold').open && document.querySelector('.news-fold a').getAttribute('href') === ${JSON.stringify(page)}`), `${lang}: the accordion opens from the keyboard and leads to ${page}`)
    check(await tab.evaluate(noSideScroll), `${lang}: the home page does not scroll sideways at 390 px`)
    check(await tab.evaluate(`getComputedStyle(document.querySelector('.space-button')).display !== 'none'`), `${lang}: the header button stays on a phone`)
    await tab.go(page)
    check(await tab.evaluate(noSideScroll) && (await tab.evaluate(toastShown)), `${lang}: on a phone the page fits and the notice shows`)
    check(await tab.evaluate(`(() => { const b = document.querySelector('[data-space-toast]').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth })()`), `${lang}: the notice fits the phone screen`)
  } finally {
    await tab.close()
  }
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
