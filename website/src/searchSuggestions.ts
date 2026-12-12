// What the search panel shows while its field is empty (see components/Search.astro).
// Each suggestion was checked against the Pagefind index: it must lead to the page that covers it.
// The section list comes from the sidebar (astro.config.mjs); this file only adds an icon and a
// one-line summary for each sidebar link, keyed by its slug. A link missing here still shows,
// with the default icon and no summary.
import type { StarlightIcon } from '@astrojs/starlight/types'

type Lang = 'en' | 'es'

export const SEARCH_EMPTY_COPY: Record<Lang, { suggested: string; searchFor: string; explore: string }> = {
  en: { suggested: 'Suggested searches', searchFor: 'Search for', explore: 'Explore the documentation' },
  es: { suggested: 'Búsquedas sugeridas', searchFor: 'Buscar', explore: 'Explora la documentación' }
}

export const SEARCH_SUGGESTIONS: Record<Lang, string[]> = {
  en: ['IDEF0 diagrams', 'Export to PDF', 'Open .mdj files', 'RAD diagrams', 'Keyboard shortcuts', 'Command palette'],
  es: ['Diagramas IDEF0', 'Exportar a PDF', 'Abrir archivos .mdj', 'Diagramas RAD', 'Atajos de teclado', 'Paleta de comandos']
}

export const SEARCH_SECTIONS: Record<string, { icon: StarlightIcon; summary: Record<Lang, string> }> = {
  download: {
    icon: 'download',
    summary: { en: 'Installers for Windows, macOS and Linux, or the web app.', es: 'Instaladores para Windows, macOS y Linux, o la app web.' }
  },
  'simple-space': {
    icon: 'seti:folder',
    summary: { en: 'New: simple diagrams with blocks you can open.', es: 'Nuevo: diagramas sencillos con bloques que se abren.' }
  },
  'docs/getting-started': {
    icon: 'rocket',
    summary: { en: 'Install OpenUML and draw your first diagram.', es: 'Instala OpenUML y dibuja tu primer diagrama.' }
  },
  'docs/tutorials': {
    icon: 'youtube',
    summary: { en: 'Short videos: the window and an IDEF0 model.', es: 'Videos cortos: la ventana y un modelo IDEF0.' }
  },
  'docs/browser': {
    icon: 'laptop',
    summary: { en: 'The web version: files, browsers and shortcuts.', es: 'La versión web: archivos, navegadores y atajos.' }
  },
  'docs/diagrams': {
    icon: 'puzzle',
    summary: { en: '15 UML diagram types, IDEF0 and RAD.', es: '15 tipos de diagrama UML, IDEF0 y RAD.' }
  },
  'docs/files': {
    icon: 'document',
    summary: { en: 'The .mdj format, recovery and exports.', es: 'El formato .mdj, la recuperación y las exportaciones.' }
  },
  'guides/idef0': {
    icon: 'notes',
    summary: { en: 'Guide: boxes, arrows, numbering and decomposition.', es: 'Guía: cajas, flechas, numeración y descomposición.' }
  },
  about: {
    icon: 'information',
    summary: { en: 'The project, its license and privacy.', es: 'El proyecto, su licencia y la privacidad.' }
  }
}
