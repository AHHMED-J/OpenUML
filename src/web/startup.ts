/**
 * The project the web build opens at start, named by the page that loads it: the Simple Space
 * editor pages of the site put `<meta name="openuml-open" content="/simple-space/My space.ssp">`
 * in their head, and a link may pass `?open=/simple-space/example.ssp`. Only `.ssp` and `.mdj`
 * files of the same site count (a path starting with one `/`): nothing is fetched from elsewhere.
 * The file is fetched, kept as a copy in the browser and opened from there; saving downloads it.
 */
import type { WebFiles } from './files'

/** The same-site path of the file to open, or null. The query wins over the page's own file. */
export function startupFilePath(search: string, metaContent: string | null | undefined): string | null {
  const fromQuery = new URLSearchParams(search).get('open')
  for (const candidate of [fromQuery, metaContent]) {
    if (!candidate) continue
    const path = candidate.trim()
    if (/^\/(?![/\\])[^?#]*\.(ssp|mdj)$/i.test(path) && !path.split('/').includes('..')) return path
  }
  return null
}

/** Fetches the file at `path` of this site and keeps it as a copy: resolves its path for the app. */
export async function fetchStartupFile(path: string, files: WebFiles, fetchFile: typeof fetch = fetch): Promise<string> {
  const response = await fetchFile(path, { credentials: 'omit' })
  if (!response.ok) throw new Error(`${path} could not be loaded (${response.status}).`)
  const last = path.split('/').pop() || 'Simple Space.ssp'
  let name = last
  try {
    name = decodeURIComponent(last)
  } catch {
    // A stray % in the name: keep it as written.
  }
  return files.keepStartupCopy(name, new Uint8Array(await response.arrayBuffer()))
}
