/**
 * Application version and update notices: the version shown in the window title and About, and
 * the check for a newer GitHub release (at startup and once a day when enabled in Preferences,
 * or from Help > Check for Updates). A newer release is shown on a card in the corner of the
 * window (see `UpdateCard`), never in a dialog, so work goes on. Where the installation can
 * update itself, Update downloads it in the background and the card then says it will be
 * installed when OpenUML closes (Restart now does it at once, through the normal close that asks
 * about unsaved changes). Elsewhere the card opens the release page. Hiding the card keeps it
 * hidden for the session; the window title and the status bar keep showing the update and
 * bring the card back. Nothing is downloaded without pressing Update.
 */
import { uiStore } from '../uiStore'
import { bridge } from './bridge'

const DAY_MS = 24 * 60 * 60 * 1000

/** Who asked: Help > Check for Updates, the app starting, or the daily check of a running app. */
type UpdateCheck = 'manual' | 'startup' | 'daily'

const ui = () => uiStore.getState()

/**
 * Asks for the latest release and records a newer one, which shows its card (unless the user hid
 * it this session; a manual check shows it again). `manual` also reports "up to date" and
 * failures.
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
        detail: `${readable(err)}\nCheck your internet connection and try again.`,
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
  // A download in progress or waiting keeps the release it is for.
  if (!ui().updateProgress) ui().setUpdate({ version: result.latest, url: result.url, canInstall: result.canInstall })
  if (manual) ui().setUpdateCardHidden(false)
}

/** The startup check, unless Preferences turned it off. */
export async function checkForUpdatesAtStartup(): Promise<void> {
  if (ui().prefs.checkForUpdates) await checkForUpdates('startup')
}

function readable(err: unknown): string {
  return err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)
}

/** Brings the update card back (status bar button, window title). */
export function offerUpdate(): void {
  if (ui().update) ui().setUpdateCardHidden(false)
}

/** The user hid the card: it stays hidden for this session. */
export function hideUpdateCard(): void {
  ui().setUpdateCardHidden(true)
}

/** Opens the release page of the update (the fallback where it cannot be installed in the app). */
export function openUpdatePage(): void {
  const update = ui().update
  if (update && bridge) bridge.openExternal(update.url)
}

/**
 * Downloads the update in the background. When it is ready it is set to install when OpenUML
 * quits, with nothing more to answer. A failure is kept for the card (Retry / release page).
 */
export async function startUpdateDownload(): Promise<void> {
  const b = bridge
  if (!b || !ui().update || ui().updateProgress?.phase === 'downloading') return
  ui().setUpdateProgress({ phase: 'downloading', percent: 0 })
  try {
    await b.downloadUpdate()
    await b.installUpdate('quit')
  } catch (err) {
    ui().setUpdateProgress({ phase: 'error', percent: 0, message: readable(err) })
    return
  }
  ui().setUpdateProgress({ phase: 'ready', percent: 100 })
}

/** Restart now: quits through the normal close (asks about unsaved changes) and starts the new version. */
export async function restartForUpdate(): Promise<void> {
  if (!bridge || ui().updateProgress?.phase !== 'ready') return
  try {
    await bridge.installUpdate('restart')
  } catch (err) {
    ui().toast(`Couldn't restart for the update: ${readable(err)}`, 'error')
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
