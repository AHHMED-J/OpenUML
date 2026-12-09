/**
 * Application version and update notices: the version shown in the window title and About, and
 * the check for a newer GitHub release (at startup and once a day when enabled in Preferences,
 * or from Help > Check for Updates). While a newer release exists it is offered on every start,
 * and after Later it stays in the window title, next to the document name, and in the status bar.
 * Where the installation can update itself, Download and install fetches the release (with the
 * progress in the status bar) and then Restart now / When I quit installs it; nothing is downloaded
 * without that choice. Elsewhere Download opens the release page.
 */
import { uiStore } from '../uiStore'
import { bridge } from './bridge'

const DAY_MS = 24 * 60 * 60 * 1000

/** Who asked: Help > Check for Updates, the app starting, or the daily check of a running app. */
type UpdateCheck = 'manual' | 'startup' | 'daily'

const ui = () => uiStore.getState()

/**
 * Asks for the latest release and records a newer one. `manual` also reports "up to date" and
 * failures. An update is offered every time, except that the daily check only interrupts a running
 * app for a release it has not offered yet.
 */
export async function checkForUpdates(check: UpdateCheck): Promise<void> {
  if (!bridge) return
  const manual = check === 'manual'
  let result: Awaited<ReturnType<typeof bridge.checkForUpdates>>
  try {
    result = await bridge.checkForUpdates()
  } catch (err) {
    if (manual) {
      await bridge.showMessageBox({
        type: 'warning',
        message: "Couldn't check for updates",
        detail: `${err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)}\nCheck your internet connection and try again.`,
        buttons: ['OK']
      })
    }
    return
  }
  if (!result.available || !result.latest || !result.url) {
    ui().setUpdate(null)
    if (manual) await bridge.showMessageBox({ type: 'info', message: `OpenUML ${result.current} is the latest version.`, buttons: ['OK'] })
    return
  }
  const news = ui().update?.version !== result.latest
  ui().setUpdate({ version: result.latest, url: result.url, canInstall: result.canInstall })
  if (check !== 'daily' || news) await offerUpdate()
}

/** The startup check, unless Preferences turned it off. */
export async function checkForUpdatesAtStartup(): Promise<void> {
  if (ui().prefs.checkForUpdates) await checkForUpdates('startup')
}

/** Shows the available update and acts on the answer. */
export async function offerUpdate(): Promise<void> {
  const update = ui().update
  if (!update || !bridge) return
  const progress = ui().updateProgress
  if (progress?.phase === 'downloading') {
    ui().toast(`Downloading OpenUML ${update.version}: ${progress.percent}%`)
    return
  }
  if (progress?.phase === 'ready') {
    await offerRestart(update.version)
    return
  }
  const current = ui().appVersion
  const you = current ? `You are using OpenUML ${current}. ` : ''
  if (update.canInstall) {
    const choice = await bridge.showMessageBox({
      type: 'info',
      message: `OpenUML ${update.version} is available`,
      detail: `${you}It is downloaded and installed from here; your files and settings are kept.`,
      buttons: ['Download and install', 'Later']
    })
    if (choice === 0) await downloadAndInstall(update)
    return
  }
  const choice = await bridge.showMessageBox({
    type: 'info',
    message: `OpenUML ${update.version} is available`,
    detail: `${you}Download the new version from its release page and install it over this one; your files and settings are kept.`,
    buttons: ['Download', 'Later']
  })
  if (choice === 0) bridge.openExternal(update.url)
}

/** Downloads the update, then asks when to install it. Falls back to the release page on failure. */
async function downloadAndInstall(update: { version: string; url: string }): Promise<void> {
  if (!bridge) return
  ui().setUpdateProgress({ phase: 'downloading', percent: 0 })
  try {
    await bridge.downloadUpdate()
  } catch (err) {
    ui().setUpdateProgress(null)
    const reason = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)
    const choice = await bridge.showMessageBox({
      type: 'warning',
      message: "Couldn't install the update",
      detail: `${reason}\nYou can download OpenUML ${update.version} from its release page instead.`,
      buttons: ['Open release page', 'Close']
    })
    if (choice === 0) bridge.openExternal(update.url)
    return
  }
  ui().setUpdateProgress({ phase: 'ready', percent: 100 })
  await offerRestart(update.version)
}

/** The update is downloaded: restart now (asking about unsaved work first) or install when the app quits. */
async function offerRestart(version: string): Promise<void> {
  if (!bridge) return
  const choice = await bridge.showMessageBox({
    type: 'info',
    message: `OpenUML ${version} is ready to install`,
    detail: 'Restart now to finish updating. You will be asked about unsaved changes first.',
    buttons: ['Restart now', 'When I quit']
  })
  try {
    await bridge.installUpdate(choice === 0 ? 'restart' : 'quit')
    if (choice !== 0) ui().toast(`OpenUML ${version} will be installed when you quit.`)
  } catch (err) {
    ui().toast(`Couldn't start the update: ${err instanceof Error ? err.message : String(err)}`, 'error')
  }
}

/** Loads the app version and schedules the daily update check. Returns a cleanup function. */
export function startUpdates(): () => void {
  const b = bridge
  if (!b) return () => undefined
  b.getAppInfo()
    .then((info) => ui().setAppVersion(info.version))
    .catch(() => undefined)
  const stopProgress = b.onUpdateProgress((percent) => {
    if (ui().updateProgress?.phase === 'downloading') ui().setUpdateProgress({ phase: 'downloading', percent })
  })
  const daily = setInterval(() => {
    if (ui().prefs.checkForUpdates) void checkForUpdates('daily')
  }, DAY_MS)
  return () => {
    clearInterval(daily)
    stopProgress()
  }
}
