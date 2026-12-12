/** SVG of a Simple Space block: rounded or square rectangle, its text, and a badge counting the blocks inside. */
import type React from 'react'
import { edgeEndShapes, edgePath, endShapePath, roundedRectPath } from '../core'
import type { EdgeLayout, NodeLayout } from '../layout/types'
import type { EdgeRendererProps } from '../render/registry'
import { SvgLines } from '../render/primitives'
import type { BlockData } from './layout'

const RADIUS = 10

export function BlockNode({ layout }: { layout: NodeLayout<BlockData> }): React.JSX.Element {
  const { box, data, style } = layout
  if (data.bare && data.image) {
    return <image href={data.image.href} x={box.left} y={box.top} width={box.width} height={box.height} preserveAspectRatio="xMidYMid meet" />
  }
  if (data.note) {
    // A note: a rectangle with its bottom-right corner folded.
    const f = Math.min(box.width, box.height) * 0.18
    const r = box.left + box.width
    const b = box.top + box.height
    const outline = `M${box.left} ${box.top}H${r}V${b - f}L${r - f} ${b}H${box.left}Z`
    const fold = `M${r - f} ${b}V${b - f}H${r}Z`
    return (
      <g>
        <path d={outline} fill={style.fillColor} stroke={style.lineColor} strokeWidth={1.5 * data.scale} strokeLinejoin="round" />
        <path d={fold} fill="rgba(0,0,0,0.12)" stroke={style.lineColor} strokeWidth={1 * data.scale} strokeLinejoin="round" />
        <Picture image={data.image} />
        <Highlights items={data.highlights} />
        <SvgLines lines={data.lines} color={style.fontColor} />
      </g>
    )
  }
  return (
    <g>
      <path d={roundedRectPath(box, data.square ? 0 : RADIUS * data.scale)} fill={style.fillColor} stroke={style.lineColor} strokeWidth={1.5 * data.scale} />
      <Picture image={data.image} />
      <Highlights items={data.highlights} />
      <SvgLines lines={data.lines} color={style.fontColor} />
      {data.inside > 0 ? (
        <text x={box.left + box.width - 8 * data.scale} y={box.top + box.height - 7 * data.scale} textAnchor="end" fontSize={11 * data.scale} fill={style.fontColor} opacity={0.6}>
          {`▸ ${data.inside}`}
        </text>
      ) : null}
    </g>
  )
}

/** A connection: its line and end marks drawn at the size of the view's `scale` (the line and the arrowhead keep their look at any zoom). */
export function ConnectionLine({ layout }: EdgeRendererProps<{ scale: number }>): React.JSX.Element | null {
  const { points, style } = layout as EdgeLayout<{ scale: number }>
  if (points.length < 2) return null
  const k = layout.data.scale
  const ends = edgeEndShapes(points, layout.tailEnd, layout.headEnd)
  const marks = (tip: { x: number; y: number }, shapes: ReturnType<typeof edgeEndShapes>['head']): React.JSX.Element => (
    <g transform={`translate(${tip.x} ${tip.y}) scale(${k}) translate(${-tip.x} ${-tip.y})`}>
      {shapes.map((shape, i) => (
        <path key={i} d={endShapePath(shape)} fill={shape.type === 'polyline' || shape.fill === 'none' ? 'none' : style.lineColor} stroke={style.lineColor} strokeWidth={1} strokeLinejoin="miter" />
      ))}
    </g>
  )
  const first = points[0] as { x: number; y: number }
  const last = points[points.length - 1] as { x: number; y: number }
  return (
    <g>
      <path d={edgePath(points, layout.lineStyle)} fill="none" stroke={style.lineColor} strokeWidth={k} />
      {marks(first, ends.tail)}
      {marks(last, ends.head)}
    </g>
  )
}

/** The picture of a block or a note, above its text. */
function Picture({ image }: { readonly image?: BlockData['image'] }): React.JSX.Element | null {
  if (!image) return null
  return <image href={image.href} x={image.box.left} y={image.box.top} width={image.box.width} height={image.box.height} preserveAspectRatio="xMidYMid meet" />
}

/** Highlighter boxes drawn behind a block's text. */
function Highlights({ items }: { readonly items?: BlockData['highlights'] }): React.JSX.Element | null {
  if (!items || items.length === 0) return null
  return (
    <g>
      {items.map((h, i) => (
        <rect key={i} x={h.rect.left} y={h.rect.top} width={h.rect.width} height={h.rect.height} fill={h.color} opacity={0.6} />
      ))}
    </g>
  )
}
