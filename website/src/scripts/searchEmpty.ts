// The empty state of the search dialog (components/Search.astro): moves the panel from its
// <template> into the dialog, shows it only while the field is empty, runs a suggested search
// when a chip is pressed, and lets arrow keys move between the input, the chips and the links.

const template = document.querySelector<HTMLTemplateElement>('#openuml-search-empty')
const frame = document.querySelector('site-search .dialog-frame')
const results = frame?.querySelector<HTMLElement>('#starlight__search')

// In `astro dev` the dialog only holds a notice (Pagefind is built with the site): nothing to do.
if (template && frame && results) {
  frame.append(template.content.cloneNode(true))
  const panel = frame.querySelector<HTMLElement>('[data-search-empty]')!

  // Pagefind draws its input a moment after the page loads.
  const input = () => results.querySelector<HTMLInputElement>('input.pagefind-ui__search-input')
  const items = () => Array.from(panel.querySelectorAll<HTMLElement>('button, a'))

  const sync = () => {
    panel.hidden = (input()?.value.trim() ?? '') !== ''
  }

  // Typing fires `input`; the clear button and Esc empty the field without one, but they toggle
  // the clear button's class, which the observer sees.
  results.addEventListener('input', sync)
  new MutationObserver(sync).observe(results, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class']
  })
  sync()

  panel.addEventListener('click', (event) => {
    const chip = (event.target as Element).closest<HTMLButtonElement>('button[data-search-query]')
    const field = input()
    if (!chip || !field) return
    field.focus()
    field.value = chip.dataset.searchQuery ?? ''
    // Pagefind's field is bound to `input` events: this runs the search.
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })

  const move = (from: number, step: number) => {
    const list = items()
    const next = from + step
    if (next < 0) input()?.focus()
    else list[Math.min(next, list.length - 1)]?.focus()
  }

  panel.addEventListener('keydown', (event) => {
    const index = items().indexOf(document.activeElement as HTMLElement)
    if (index < 0) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') move(index, 1)
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') move(index, -1)
    else return
    event.preventDefault()
  })

  results.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' && event.target === input() && !panel.hidden) {
      event.preventDefault()
      items()[0]?.focus()
    }
  })
}
