// The notices of the Simple Space editor page (src/components/SpaceEditor.astro), over the app.
// The trial notice stays closed for the rest of the visit once its X is pressed; the small-screen
// notice shows only under 900 px (editor.css) and closes for the visit too. Escape is the app's.
const KEY = 'openuml-space-editor-closed'
const read = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || '[]')
  } catch {
    return []
  }
}
const closed = new Set(read())
for (const notice of document.querySelectorAll('[data-notice]')) {
  const name = notice.getAttribute('data-notice')
  if (closed.has(name)) notice.hidden = true
  notice.querySelector('[data-close]')?.addEventListener('click', () => {
    notice.hidden = true
    closed.add(name)
    try {
      sessionStorage.setItem(KEY, JSON.stringify([...closed]))
    } catch {
      // Storage blocked: the notice stays closed until the page reloads.
    }
  })
}
