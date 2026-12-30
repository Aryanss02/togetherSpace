import { useId, type CSSProperties } from 'react'

type Props = {
  pieceId: number
  rows: number
  columns: number
  imageData?: string
  outlined?: boolean
  className?: string
  style?: CSSProperties
}

function hashSign(seed: number): number {
  let value = seed | 0
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b)
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b)
  value ^= value >>> 16

  return (value & 1) === 0 ? 1 : -1
}

/**
 * Creates one complete edge using absolute local coordinates.
 * Positive sign = outward tab.
 * Negative sign = inward socket.
 */
function edgePath(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  normalX: number,
  normalY: number,
  sign: number,
): string {
  const dx = endX - startX
  const dy = endY - startY

  const point = (t: number, depth = 0) => {
    const x = startX + dx * t + normalX * depth
    const y = startY + dy * t + normalY * depth

    return `${x.toFixed(2)} ${y.toFixed(2)}`
  }

  if (sign === 0) {
    return `L ${point(1)}`
  }

  const depth = 12.5 * sign

  return [
    `L ${point(0.32)}`,
    `C ${point(0.38)} ${point(0.37, depth * 0.72)} ${point(0.44, depth * 0.72)}`,
    `C ${point(0.48, depth * 0.72)} ${point(0.45, depth * 1.48)} ${point(0.50, depth * 1.48)}`,
    `C ${point(0.55, depth * 1.48)} ${point(0.52, depth * 0.72)} ${point(0.56, depth * 0.72)}`,
    `C ${point(0.63, depth * 0.72)} ${point(0.62)} ${point(0.68)}`,
    `L ${point(1)}`,
  ].join(' ')
}

export function getJigsawPiecePath(
  pieceId: number,
  rows: number,
  columns: number,
): string {
  const row = Math.floor(pieceId / columns)
  const column = pieceId % columns

  // The same boundary always gets the same shape.
  // The neighboring piece receives its complementary socket.
  const horizontalBoundary = (boundaryRow: number) =>
    hashSign(boundaryRow * 10007 + column * 97 + 11)

  const verticalBoundary = (boundaryColumn: number) =>
    hashSign(row * 10009 + boundaryColumn * 89 + 23)

  const top = row === 0 ? 0 : -horizontalBoundary(row)
  const right = column === columns - 1
    ? 0
    : verticalBoundary(column + 1)

  const bottom = row === rows - 1
    ? 0
    : horizontalBoundary(row + 1)

  const left = column === 0
    ? 0
    : -verticalBoundary(column)

  return [
    'M 0 0',

    // Top: left to right.
    edgePath(0, 0, 100, 0, 0, -1, top),

    // Right: top to bottom.
    edgePath(100, 0, 100, 100, 1, 0, right),

    // Bottom: right to left.
    edgePath(100, 100, 0, 100, 0, 1, bottom),

    // Left: bottom to top.
    edgePath(0, 100, 0, 0, -1, 0, left),

    'Z',
  ].join(' ')
}

export default function JigsawPieceGraphic({
  pieceId,
  rows,
  columns,
  imageData,
  outlined = false,
  className = '',
  style,
}: Props) {
  const row = Math.floor(pieceId / columns)
  const column = pieceId % columns

  const path = getJigsawPiecePath(pieceId, rows, columns)
  const uniqueId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const clipId = `jigsaw-clip-${uniqueId}-${pieceId}`

  return (
    <svg
      viewBox="-26 -26 152 152"
      preserveAspectRatio="none"
      className={className}
      style={{
        display: 'block',
        overflow: 'visible',
        ...style,
      }}
      aria-hidden="true"
    >
      {!outlined && imageData && (
        <defs>
          <clipPath id={clipId} clipPathUnits="userSpaceOnUse">
            <path d={path} />
          </clipPath>
        </defs>
      )}

      {outlined ? (
        <path
          d={path}
          fill="rgba(255,255,255,0.025)"
          stroke="rgba(190,190,220,0.52)"
          strokeWidth="1.6"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ) : imageData ? (
        <>
          <image
            href={imageData}
            x={-column * 100}
            y={-row * 100}
            width={columns * 100}
            height={rows * 100}
            preserveAspectRatio="none"
            clipPath={`url(#${clipId})`}
          />

          <path
            d={path}
            fill="none"
            stroke="rgba(255,255,255,0.92)"
            strokeWidth="1.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </>
      ) : null}
    </svg>
  )
}