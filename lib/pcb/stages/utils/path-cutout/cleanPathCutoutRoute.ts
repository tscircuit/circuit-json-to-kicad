export interface PathCutoutPoint {
  x: number
  y: number
}

const POINT_EPSILON = 1e-6

/** Filters non-finite coordinates and removes consecutive duplicate vertices. */
export const cleanPathCutoutRoute = (
  route: ReadonlyArray<{ x: number; y: number }>,
): PathCutoutPoint[] => {
  if (!Array.isArray(route)) return []

  const cleaned: PathCutoutPoint[] = []
  for (const point of route) {
    if (
      !point ||
      typeof point.x !== "number" ||
      typeof point.y !== "number" ||
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y)
    ) {
      continue
    }

    const previous = cleaned[cleaned.length - 1]
    if (
      previous &&
      Math.hypot(point.x - previous.x, point.y - previous.y) <= POINT_EPSILON
    ) {
      continue
    }

    cleaned.push({ x: point.x, y: point.y })
  }

  return cleaned
}
