/** The way out of a block: Back and the levels from the top-level space down to the open one. */
import { useEffect } from 'react'
import type React from 'react'
import { crumbsOf } from '../../diagram'
import { UiIcon } from '../icons'
import { uiStore } from '../uiStore'
import { SpaceControls } from './SpaceControls'
import { SpaceOptions } from './SpaceOptions'
import { useSimpleSpaceKeys } from './useSimpleSpaceKeys'
import { goToLevel, leaveSimpleSpace, useActiveSimpleSpace } from './useSimpleSpace'

export function SpaceCrumbs(): React.JSX.Element | null {
  const diagram = useActiveSimpleSpace()
  useSimpleSpaceKeys()
  // Leaving the space (or closing the last one) ends the reader view.
  useEffect(() => () => uiStore.getState().setSpaceReader(false), [])
  if (!diagram) return null
  const crumbs = crumbsOf(diagram)
  const up = crumbs.length > 1 ? crumbs[crumbs.length - 2] : null
  return (
    <nav className="space-crumbs" aria-label="Levels">
      {/* One level up; from the top level it leaves the space for the full window. */}
      <button
        className="icon-button"
        aria-label={up ? 'Back one level' : 'Back to all diagrams'}
        data-tip={up ? 'Back one level (Shift+Tab)' : 'Back to all diagrams'}
        onClick={() => (up ? goToLevel(up.diagram) : leaveSimpleSpace())}
      >
        <UiIcon name="chevron-left" size={14} />
      </button>
      <ol>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1
          return (
            <li key={c.diagram._id}>
              {last ? (
                <span className="space-crumb current" aria-current="page">
                  {c.title}
                </span>
              ) : (
                <button className="space-crumb" onClick={() => goToLevel(c.diagram)}>
                  {c.title}
                </button>
              )}
              {last ? null : <UiIcon name="chevron-right" size={11} />}
            </li>
          )
        })}
      </ol>
      <SpaceOptions />
      <SpaceControls />
    </nav>
  )
}
