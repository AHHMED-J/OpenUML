/** The way out of a block: Back and the levels from the top-level space down to the open one. */
import type React from 'react'
import { crumbsOf } from '../../diagram'
import { UiIcon } from '../icons'
import { goToLevel, useActiveSimpleSpace } from './useSimpleSpace'

export function SpaceCrumbs(): React.JSX.Element | null {
  const diagram = useActiveSimpleSpace()
  if (!diagram) return null
  const crumbs = crumbsOf(diagram)
  const up = crumbs.length > 1 ? crumbs[crumbs.length - 2] : null
  return (
    <nav className="space-crumbs" aria-label="Levels">
      <button className="icon-button" aria-label="Back one level" data-tip="Back one level" disabled={!up} onClick={() => up && goToLevel(up.diagram)}>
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
    </nav>
  )
}
