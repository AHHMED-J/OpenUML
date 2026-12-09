import { beforeEach, describe, expect, it, vi } from 'vitest'
import { uiStore } from '../uiStore'

const bridge = vi.hoisted(() => ({
  checkForUpdates: vi.fn(),
  showMessageBox: vi.fn(),
  openExternal: vi.fn(),
  downloadUpdate: vi.fn(),
  installUpdate: vi.fn()
}))
vi.mock('./bridge', () => ({ bridge, isMac: true, isWeb: false, platform: 'darwin' }))

const { checkForUpdates, checkForUpdatesAtStartup, hideUpdateCard, offerUpdate, openUpdatePage, restartForUpdate, startUpdateDownload } = await import('./updates')
const { windowTitle } = await import('./fileOps')

const newer = (latest: string, canInstall = false) => ({ current: '0.1.8', latest, url: `https://example.test/${latest}`, available: true, canInstall })
const offers = () => bridge.showMessageBox.mock.calls.length

beforeEach(() => {
  vi.clearAllMocks()
  uiStore.getState().setUpdate(null)
  uiStore.getState().setUpdateProgress(null)
  uiStore.getState().setUpdateCardHidden(false)
  bridge.downloadUpdate.mockResolvedValue(undefined)
  bridge.installUpdate.mockResolvedValue(undefined)
  uiStore.getState().setPrefs({ checkForUpdates: true })
  bridge.showMessageBox.mockResolvedValue(1) // Later
})

describe('update notices', () => {
  it('shows a card for a newer version without any dialog, and keeps it known after Later', async () => {
    bridge.checkForUpdates.mockResolvedValue(newer('0.2.0'))
    await checkForUpdatesAtStartup()
    expect(offers()).toBe(0)
    expect(uiStore.getState().update?.version).toBe('0.2.0')
    expect(uiStore.getState().updateCardHidden).toBe(false)
    hideUpdateCard()
    expect(uiStore.getState().updateCardHidden).toBe(true)
    expect(uiStore.getState().update?.version).toBe('0.2.0')
  })

  it('keeps the card hidden for the session, on later checks, until the user asks again', async () => {
    bridge.checkForUpdates.mockResolvedValue(newer('0.2.0'))
    await checkForUpdatesAtStartup()
    hideUpdateCard()
    await checkForUpdates('daily')
    expect(uiStore.getState().updateCardHidden).toBe(true)
    offerUpdate()
    expect(uiStore.getState().updateCardHidden).toBe(false)
    hideUpdateCard()
    await checkForUpdates('manual')
    expect(uiStore.getState().updateCardHidden).toBe(false)
  })

  it('does not download until Update is pressed', async () => {
    bridge.checkForUpdates.mockResolvedValue(newer('0.2.0', true))
    await checkForUpdatesAtStartup()
    expect(bridge.downloadUpdate).not.toHaveBeenCalled()
    expect(uiStore.getState().updateProgress).toBeNull()
  })

  it('downloads in the background and then installs when the app quits', async () => {
    bridge.checkForUpdates.mockResolvedValue(newer('0.2.0', true))
    await checkForUpdatesAtStartup()
    let finish = (): void => undefined
    bridge.downloadUpdate.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
    const running = startUpdateDownload()
    expect(uiStore.getState().updateProgress).toEqual({ phase: 'downloading', percent: 0 })
    finish()
    await running
    expect(bridge.installUpdate).toHaveBeenCalledWith('quit')
    expect(uiStore.getState().updateProgress?.phase).toBe('ready')
    expect(offers()).toBe(0)
  })

  it('Restart now asks the app to restart (through the normal close)', async () => {
    bridge.checkForUpdates.mockResolvedValue(newer('0.2.0', true))
    await checkForUpdatesAtStartup()
    await restartForUpdate()
    expect(bridge.installUpdate).not.toHaveBeenCalled()
    await startUpdateDownload()
    await restartForUpdate()
    expect(bridge.installUpdate).toHaveBeenLastCalledWith('restart')
  })

  it('keeps a failure for the card, lets the user retry, and can open the release page', async () => {
    bridge.checkForUpdates.mockResolvedValue(newer('0.2.0', true))
    await checkForUpdatesAtStartup()
    bridge.downloadUpdate.mockRejectedValueOnce(new Error("Error invoking remote method 'x': Error: The download does not match its checksum"))
    await startUpdateDownload()
    expect(uiStore.getState().updateProgress).toEqual({ phase: 'error', percent: 0, message: 'The download does not match its checksum' })
    expect(bridge.installUpdate).not.toHaveBeenCalled()
    openUpdatePage()
    expect(bridge.openExternal).toHaveBeenCalledWith('https://example.test/0.2.0')
    await startUpdateDownload()
    expect(uiStore.getState().updateProgress?.phase).toBe('ready')
  })

  it('does not change the release a download is for', async () => {
    bridge.checkForUpdates.mockResolvedValue(newer('0.2.0', true))
    await checkForUpdatesAtStartup()
    await startUpdateDownload()
    bridge.checkForUpdates.mockResolvedValue(newer('0.3.0', true))
    await checkForUpdates('daily')
    expect(uiStore.getState().update?.version).toBe('0.2.0')
  })

  it('says nothing when up to date, or when the check fails, unless asked', async () => {
    bridge.checkForUpdates.mockResolvedValue({ current: '0.1.8', latest: '0.1.8', url: 'x', available: false, canInstall: false })
    await checkForUpdatesAtStartup()
    bridge.checkForUpdates.mockRejectedValue(new Error('offline'))
    await checkForUpdatesAtStartup()
    expect(offers()).toBe(0)
    await checkForUpdates('manual')
    expect(offers()).toBe(1)
  })

  it('stays quiet at startup when Preferences turned the check off', async () => {
    uiStore.getState().setPrefs({ checkForUpdates: false })
    await checkForUpdatesAtStartup()
    expect(bridge.checkForUpdates).not.toHaveBeenCalled()
  })

  it('forgets the notice once the app is up to date', async () => {
    bridge.checkForUpdates.mockResolvedValue(newer('0.2.0'))
    await checkForUpdatesAtStartup()
    bridge.checkForUpdates.mockResolvedValue({ current: '0.2.0', latest: '0.2.0', url: 'x', available: false, canInstall: false })
    await checkForUpdatesAtStartup()
    expect(uiStore.getState().update).toBeNull()
  })
})

describe('window title', () => {
  it('shows the newer version next to the document name', () => {
    expect(windowTitle('/a/plan.mdj', 'x', true, '0.1.8', '0.2.0')).toBe('OpenUML 0.1.8 — plan.mdj • — New version 0.2.0 available')
    expect(windowTitle('/a/plan.mdj', 'x', false, '0.1.8')).toBe('OpenUML 0.1.8 — plan.mdj')
  })
})
