/**
 * In-app updates. Windows (installer) and Linux (AppImage) use electron-updater against the
 * project's GitHub releases; macOS, whose ad hoc signature electron-updater cannot use, downloads
 * the release zip itself, checks it and swaps the .app after the app quit (see `updateFeed.ts`).
 * Everything starts from a user confirmation: nothing is downloaded on its own. Where an update
 * cannot be applied in place (development build, AppImage not in use, app not replaceable) the
 * caller falls back to opening the release page.
 */
import { app, net } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, createWriteStream, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { autoUpdater } from 'electron-updater'
import {
  bundleMatches,
  bundlePathOf,
  hashMatches,
  isAllowedDownloadUrl,
  isReplaceableBundlePath,
  MAX_FEED_BYTES,
  parseUpdateFeed,
  pickMacZip,
  releaseFileUrl,
  SWAP_SCRIPT,
  type UpdateFeed
} from './updateFeed'

const run = promisify(execFile)

export type InstallWhen = 'restart' | 'quit' | 'cancel'

interface MacStaged {
  readonly version: string
  readonly bundle: string
  readonly folder: string
}

let macStaged: MacStaged | null = null
/** Version downloaded by electron-updater, waiting to be installed. */
let electronUpdaterReady: string | null = null
/** Set when the user chose to install: the app quits (asking about unsaved work) and applies it. */
let installOnQuit: InstallWhen | null = null
let downloading = false
let progressListener: ((percent: number) => void) | null = null
let wired = false

/** Reports download progress (0 to 100) to the window. */
export function onProgress(listener: (percent: number) => void): void {
  progressListener = listener
}

/** Which in-app mechanism this install can use: null means "open the release page instead". */
function updateMechanism(): 'mac' | 'electron-updater' | null {
  if (!app.isPackaged) return null
  if (process.platform === 'darwin') return isReplaceableBundlePath(bundlePathOf(process.execPath)) ? 'mac' : null
  if (process.platform === 'win32') return 'electron-updater'
  if (process.platform === 'linux') return process.env['APPIMAGE'] ? 'electron-updater' : null
  return null
}

/** True when the installed app and its folder can be written by this user (needed to replace it on macOS). */
function bundleWritable(bundle: string): boolean {
  try {
    accessSync(dirname(bundle), constants.W_OK)
    accessSync(bundle, constants.W_OK)
    return true
  } catch {
    return false
  }
}

/** Whether an update can be downloaded and installed from inside the app. */
export function canInstallInApp(): boolean {
  const mechanism = updateMechanism()
  if (mechanism === 'mac') return bundleWritable(bundlePathOf(process.execPath) as string)
  return mechanism !== null
}

async function fetchChecked(url: string, signal: AbortSignal): Promise<Response> {
  if (!isAllowedDownloadUrl(url)) throw new Error('Update address not allowed')
  const response = await net.fetch(url, { signal, redirect: 'follow', headers: { 'User-Agent': `OpenUML/${app.getVersion()}` } })
  if (!response.ok) throw new Error(`The update server answered ${response.status}`)
  // The CDN redirect must also stay on GitHub.
  if (response.url && !isAllowedDownloadUrl(response.url)) throw new Error('Update redirected to an address that is not allowed')
  return response
}

async function readFeed(version: string): Promise<UpdateFeed | null> {
  const url = releaseFileUrl(version, 'latest-mac.yml')
  if (!url) return null
  const response = await fetchChecked(url, AbortSignal.timeout(20_000))
  const text = await response.text()
  if (text.length > MAX_FEED_BYTES) return null
  return parseUpdateFeed(text)
}

async function plistValue(bundle: string, key: string): Promise<string> {
  const { stdout } = await run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', join(bundle, 'Contents', 'Info.plist')])
  return stdout.trim()
}

/** macOS: downloads, checks and unpacks release `version`; the swap itself happens at quit. */
async function downloadMac(version: string): Promise<void> {
  const feed = await readFeed(version)
  if (!feed || feed.version !== version) throw new Error('The release has no update information')
  const file = pickMacZip(feed, process.arch)
  if (!file) throw new Error('The release has no download for this Mac')
  const url = releaseFileUrl(version, file.url)
  if (!url) throw new Error('Update address not allowed')

  const folder = await mkdtemp(join(app.getPath('temp'), 'openuml-update-'))
  try {
    const response = await fetchChecked(url, AbortSignal.timeout(15 * 60_000))
    if (!response.body) throw new Error('Empty download')
    const zip = join(folder, 'update.zip')
    const out = createWriteStream(zip, { mode: 0o600 })
    const hash = createHash('sha512')
    let received = 0
    let lastPercent = -1
    const reader = response.body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        received += value.byteLength
        if (received > file.size) throw new Error('The download is larger than announced')
        hash.update(value)
        if (!out.write(value)) await new Promise<void>((resolve) => out.once('drain', resolve))
        const percent = Math.floor((received / file.size) * 100)
        if (percent !== lastPercent) {
          lastPercent = percent
          progressListener?.(percent)
        }
      }
    } finally {
      await new Promise<void>((resolve) => out.end(resolve))
    }
    if (received !== file.size) throw new Error('The download is incomplete')
    if (!hashMatches(file.sha512, hash.digest('base64'))) throw new Error('The download does not match its checksum')

    const unpacked = join(folder, 'unpacked')
    await run('/usr/bin/ditto', ['-x', '-k', zip, unpacked])
    const bundle = join(unpacked, 'OpenUML.app')
    const info = { id: await plistValue(bundle, 'CFBundleIdentifier'), version: await plistValue(bundle, 'CFBundleShortVersionString') }
    if (!bundleMatches(info, version)) throw new Error('The downloaded app is not the expected one')
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle])
    await rm(zip, { force: true })
    if (macStaged) await rm(macStaged.folder, { recursive: true, force: true })
    macStaged = { version, bundle, folder }
  } catch (err) {
    await rm(folder, { recursive: true, force: true })
    throw err
  }
}

function configureElectronUpdater(): void {
  if (wired) return
  wired = true
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false
  autoUpdater.on('download-progress', (p) => progressListener?.(Math.max(0, Math.min(100, Math.floor(p.percent)))))
}

/** Downloads (and verifies) release `version`. Rejects with a readable message on failure. */
export async function downloadUpdate(version: string): Promise<void> {
  if (downloading) throw new Error('An update is already downloading')
  const mechanism = updateMechanism()
  if (!mechanism || !canInstallInApp()) throw new Error('This installation cannot update itself')
  downloading = true
  try {
    if (mechanism === 'mac') {
      await downloadMac(version)
    } else {
      configureElectronUpdater()
      const result = await autoUpdater.checkForUpdates()
      if (!result || result.updateInfo.version !== version) throw new Error('The release is not ready to install yet')
      await autoUpdater.downloadUpdate()
      electronUpdaterReady = version
    }
  } finally {
    downloading = false
  }
}

/** True once an update was downloaded and is waiting to be installed. */
function hasStagedUpdate(): boolean {
  return macStaged !== null || electronUpdaterReady !== null
}

/**
 * Chooses when the downloaded update is installed and returns true when the app should quit now
 * (the caller quits through the normal path, which asks about unsaved work).
 */
export function chooseInstall(when: InstallWhen): boolean {
  if (when === 'cancel') {
    // A restart that was called off (Cancel on the save question): the update waits for a later quit.
    if (installOnQuit === 'restart') installOnQuit = 'quit'
    return false
  }
  if (!hasStagedUpdate()) return false
  installOnQuit = when
  return when === 'restart'
}

/** Applies the chosen update once the app has quit. Called from the `quit` event, so it is synchronous. */
export function applyOnQuit(): void {
  const when = installOnQuit
  if (!when) return
  installOnQuit = null
  if (macStaged) applyMac(macStaged, when === 'restart')
  else if (electronUpdaterReady) autoUpdater.quitAndInstall(true, when === 'restart')
}

function applyMac(staged: MacStaged, relaunch: boolean): void {
  const target = bundlePathOf(process.execPath)
  if (!target) return
  const script = join(staged.folder, 'swap.sh')
  writeFileSync(script, SWAP_SCRIPT, { mode: 0o700 })
  const child = spawn('/bin/bash', [script, String(process.pid), target, staged.bundle, relaunch ? '1' : '0', join(staged.folder, 'update.log')], {
    detached: true,
    stdio: 'ignore'
  })
  child.unref()
}
