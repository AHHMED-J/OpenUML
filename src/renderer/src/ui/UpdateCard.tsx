/** The card in the corner of the window that offers, downloads and finishes an update (never a dialog). */
import type React from 'react'
import { hideUpdateCard, openUpdatePage, restartForUpdate, startUpdateDownload } from './app/updates'
import { UiIcon } from './icons'
import { useUiStore } from './uiStore'

export function UpdateCard(): React.JSX.Element | null {
  const update = useUiStore((s) => s.update)
  const progress = useUiStore((s) => s.updateProgress)
  const hidden = useUiStore((s) => s.updateCardHidden)
  const current = useUiStore((s) => s.appVersion)
  if (!update || hidden) return null

  const phase = progress?.phase
  const title =
    phase === 'ready' ? 'Update ready' : phase === 'downloading' ? `Downloading OpenUML ${update.version}` : phase === 'error' ? "Couldn't update OpenUML" : `OpenUML ${update.version} is available`

  return (
    <div className={`update-card${phase === 'error' ? ' error' : ''}`} role="region" aria-label="Update" aria-live="polite">
      <div className="update-card-head">
        <strong>{title}</strong>
        <button className="icon-button" aria-label="Hide" data-tip="Hide" onClick={hideUpdateCard}>
          <UiIcon name="close" size={12} />
        </button>
      </div>
      {phase === 'downloading' ? (
        <>
          <div className="update-card-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress?.percent ?? 0}>
            <div style={{ width: `${progress?.percent ?? 0}%` }} />
          </div>
          <p>{progress?.percent ?? 0}%. You can keep working.</p>
        </>
      ) : phase === 'ready' ? (
        <>
          <p>OpenUML {update.version} will be installed when you close OpenUML.</p>
          <div className="update-card-actions">
            <button className="button small" onClick={() => void restartForUpdate()}>
              Restart now
            </button>
          </div>
        </>
      ) : phase === 'error' ? (
        <>
          <p>{progress?.message}</p>
          <div className="update-card-actions">
            <button className="button small primary" onClick={() => void startUpdateDownload()}>
              Retry
            </button>
            <button className="button small" onClick={openUpdatePage}>
              Open release page
            </button>
          </div>
        </>
      ) : (
        <>
          <p>{current ? `You are using OpenUML ${current}. ` : ''}Your files and settings are kept.</p>
          <div className="update-card-actions">
            {update.canInstall ? (
              <button className="button small primary" onClick={() => void startUpdateDownload()}>
                Update
              </button>
            ) : (
              <button className="button small primary" onClick={openUpdatePage}>
                Download
              </button>
            )}
            <button className="button small" onClick={hideUpdateCard}>
              Later
            </button>
          </div>
        </>
      )}
    </div>
  )
}
