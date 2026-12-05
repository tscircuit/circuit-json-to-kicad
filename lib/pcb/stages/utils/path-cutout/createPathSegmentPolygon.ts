import { getRectanglePoints } from "../getRectanglePoints"
import type { PathCutoutPoint } from "./cleanPathCutoutRoute"

const LENGTH_EPSILON = 1e-6

/** Builds a board-space polygon for a single straight path cutout segment. */
export const createPathSegmentPolygon = ({
  from,
  to,
  slotWidth,
  cornerRadius,
}: {
  from: PathCutoutPoint
  to: PathCutoutPoint
  slotWidth: number
  cornerRadius: number
}): PathCutoutPoint[] | null => {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  if (length === 0 || length <= LENGTH_EPSILON || !(slotWidth > 0)) return null

  const centerX = (from.x + to.x) / 2
  const centerY = (from.y + to.y) / 2
  const cos = dx / length
  const sin = dy / length

  const localPoints = getRectanglePoints({
    width: length,
    height: slotWidth,
    corner_radius: cornerRadius,
  })

  return localPoints.map((point) => ({
    x: centerX + point.x * cos - point.y * sin,
    y: centerY + point.x * sin + point.y * cos,
  }))
}
