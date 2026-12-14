import type { Point } from "circuit-json"

export type SchematicWireSegment = { from: Point; to: Point }

export function projectPointOntoSegment({
  point,
  from,
  to,
}: SchematicWireSegment & { point: Point }): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return from
  const fraction = Math.max(
    0,
    Math.min(
      1,
      ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared,
    ),
  )
  return { x: from.x + fraction * dx, y: from.y + fraction * dy }
}

export function isPointOnSchematicSegment({
  point,
  ...segment
}: SchematicWireSegment & { point: Point }): boolean {
  const projection = projectPointOntoSegment({ point, ...segment })
  return Math.hypot(point.x - projection.x, point.y - projection.y) < 1e-7
}
