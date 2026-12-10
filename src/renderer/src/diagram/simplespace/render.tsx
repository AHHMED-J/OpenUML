/** SVG of a Simple Space block: rounded or square rectangle, its text, and a badge counting the blocks inside. */
import type React from 'react'
import { roundedRectPath } from '../core'
import type { NodeLayout } from '../layout/types'
import { SvgLines } from '../render/primitives'
import type { BlockData } from './layout'

const RADIUS = 10

export function BlockNode({ layout }: { layout: NodeLayout<BlockData> }): React.JSX.Element {
  const { box, data, style } = layout
  return (
    <g>
      <path d={roundedRectPath(box, data.square ? 0 : RADIUS)} fill={style.fillColor} stroke={style.lineColor} strokeWidth={1.5} />
      {data.image ? <image href={data.image.href} x={data.image.box.left} y={data.image.box.top} width={data.image.box.width} height={data.image.box.height} preserveAspectRatio="xMidYMid meet" /> : null}
      <SvgLines lines={data.lines} color={style.fontColor} />
      {data.inside > 0 ? (
        <text x={box.left + box.width - 8} y={box.top + box.height - 7} textAnchor="end" fontSize={11} fill={style.fontColor} opacity={0.6}>
          {`▸ ${data.inside}`}
        </text>
      ) : null}
    </g>
  )
}
