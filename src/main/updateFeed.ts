/**
 * Pure parts of the in-app updater for macOS: reading `latest-mac.yml`, choosing the download for
 * this CPU, checking where it may be fetched from and that it is intact, and deciding whether the
 * installed app can be replaced in place. Kept free of Electron so it can be unit tested; the
 * downloading and the swap are done by `appUpdater.ts`.
 */
import { createHash } from 'node:crypto'

/** The only hosts a release file may be downloaded from (GitHub, and its release-asset CDN). */
const DOWNLOAD_HOSTS: ReadonlySet<string> = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'])
/** Largest update accepted (the macOS zips are about 100 MB). */
export const MAX_UPDATE_BYTES = 600 * 1024 * 1024
/** Largest `latest-mac.yml` accepted. */
export const MAX_FEED_BYTES = 256 * 1024
const RELEASE_DOWNLOAD_BASE = 'https://github.com/AHHMED-J/OpenUML/releases/download'
const MAC_BUNDLE_ID = 'io.github.ahhmed-j.openuml'

export interface FeedFile {
  readonly url: string
  /** Base64 SHA-512 of the file. */
  readonly sha512: string
  readonly size: number
}

export interface UpdateFeed {
  readonly version: string
  readonly files: readonly FeedFile[]
}

/** A plain file name (no path, no scheme): what the feed may name. */
function isPlainFileName(name: unknown): name is string {
  return typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/.test(name) && !name.includes('..')
}

function unquote(value: string): string {
  const v = value.trim()
  return /^(['"]).*\1$/.test(v) ? v.slice(1, -1) : v
}

/**
 * Reads the part of electron-builder's `latest-mac.yml` that matters: `version` and the `files`
 * list (`url`, `sha512`, `size`). Null when the text is not a usable feed.
 */
export function parseUpdateFeed(text: string): UpdateFeed | null {
  if (typeof text !== 'string' || text.length > MAX_FEED_BYTES) return null
  let version: string | null = null
  const files: FeedFile[] = []
  let inFiles = false
  let current: { url?: string; sha512?: string; size?: number } | null = null
  const flush = (): void => {
    if (current?.url && current.sha512 && typeof current.size === 'number') files.push({ url: current.url, sha512: current.sha512, size: current.size })
    current = null
  }
  for (const raw of text.split(/\r?\n/)) {
    if (/^\S/.test(raw)) {
      // A top-level key ends the list.
      flush()
      inFiles = /^files:\s*$/.test(raw)
      const m = /^version:\s*(.+)$/.exec(raw)
      if (m) version = unquote(m[1] as string)
      continue
    }
    if (!inFiles) continue
    const item = /^\s*-\s+(\w+):\s*(.*)$/.exec(raw)
    if (item) flush()
    const kv = item ?? /^\s+(\w+):\s*(.*)$/.exec(raw)
    if (!kv) continue
    current ??= {}
    const [, key, value] = kv as unknown as [string, string, string]
    if (key === 'url') current.url = unquote(value)
    else if (key === 'sha512') current.sha512 = unquote(value)
    else if (key === 'size' && /^\d+$/.test(value.trim())) current.size = Number(value.trim())
  }
  flush()
  if (!version || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) || files.length === 0) return null
  return { version, files }
}

/** The zip of `arch` (`arm64` / `x64`) in the feed, or null: the name is `OpenUML-<v>-mac-<arch>.zip`. */
export function pickMacZip(feed: UpdateFeed, arch: string): FeedFile | null {
  if (arch !== 'arm64' && arch !== 'x64') return null
  const suffix = `-mac-${arch}.zip`
  const hit = feed.files.find((f) => isPlainFileName(f.url) && f.url.endsWith(suffix) && f.url.startsWith(`OpenUML-${feed.version}-`))
  if (!hit || hit.size <= 0 || hit.size > MAX_UPDATE_BYTES) return null
  return hit
}

/** The address of a file of release `version`, or null when the name is not a plain file name. */
export function releaseFileUrl(version: string, name: string): string | null {
  if (!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) || !isPlainFileName(name)) return null
  return `${RELEASE_DOWNLOAD_BASE}/v${version}/${name}`
}

/** True for an https address on GitHub or its asset CDN (used for the start and the end of a redirect). */
export function isAllowedDownloadUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.port === '' && u.username === '' && u.password === '' && DOWNLOAD_HOSTS.has(u.hostname)
  } catch {
    return false
  }
}

/** Base64 SHA-512 of `data`. */
export function sha512Base64(data: Uint8Array): string {
  return createHash('sha512').update(data).digest('base64')
}

/** Whether `actual` equals the feed's `expected` digest (constant length base64, plain compare is fine). */
export function hashMatches(expected: string, actual: string): boolean {
  return expected.length > 0 && expected === actual
}

/** The `.app` bundle that contains the running executable, or null when it is not inside one. */
export function bundlePathOf(execPath: string): string | null {
  const m = /^(.*\.app)\/Contents\/MacOS\/[^/]+$/.exec(execPath)
  return m ? (m[1] as string) : null
}

/**
 * Whether the installed bundle may be replaced in place: not run from a mounted disk image and
 * not "translocated" (macOS runs an app downloaded with quarantine from a read-only random copy).
 */
export function isReplaceableBundlePath(bundle: string | null): boolean {
  if (!bundle || !bundle.startsWith('/')) return false
  if (bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/')) return false
  return !/[\n\r\0]/.test(bundle)
}

/** Whether the unpacked bundle is this app at the expected version. */
export function bundleMatches(info: { id: string; version: string }, expectedVersion: string): boolean {
  return info.id === MAC_BUNDLE_ID && info.version === expectedVersion
}

/**
 * Script run by the detached helper after the app quit: waits for it to end, moves the old bundle
 * aside, copies the new one in its place and starts it (when `relaunch` is 1); if anything fails
 * the old bundle is put back. Arguments: pid, installed .app, new .app, relaunch (0/1), log file.
 */
export const SWAP_SCRIPT = `#!/bin/bash
PID="$1"; TARGET="$2"; NEW="$3"; RELAUNCH="$4"; LOG="$5"
exec >>"$LOG" 2>&1
n=0
while kill -0 "$PID" 2>/dev/null; do
  sleep 0.3; n=$((n+1))
  if [ "$n" -gt 200 ]; then echo "app did not quit"; exit 1; fi
done
OLD="$TARGET.old-$$"
if ! mv "$TARGET" "$OLD"; then echo "could not move the old app"; exit 1; fi
if ! ditto "$NEW" "$TARGET"; then
  echo "copy failed, restoring"; rm -rf "$TARGET"; mv "$OLD" "$TARGET"
  [ "$RELAUNCH" = "1" ] && open "$TARGET"
  exit 1
fi
xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null
rm -rf "$OLD" "$NEW"
[ "$RELAUNCH" = "1" ] && open "$TARGET"
echo "updated"
exit 0
`
