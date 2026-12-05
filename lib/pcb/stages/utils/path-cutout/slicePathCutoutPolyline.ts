import type { PathCutoutPoint } from "./cleanPathCutoutRoute"

const LENGTH_EPSILON = 1e-6

/** Slices a polyline into dashed sub-polylines when slotLength and spaceBetweenSlots are positive. */
export const slicePathCutoutPolyline = ({
  points,
  slotLength,
  spaceBetweenSlots,
}: {
  points: PathCutoutPoint[]
  slotLength?: number
  spaceBetweenSlots?: number
}): PathCutoutPoint[][] => {
  if (points.length < 2) return []

  if (
    !(
      typeof slotLength === "number" &&
      Number.isFinite(slotLength) &&
      slotLength > LENGTH_EPSILON &&
      typeof spaceBetweenSlots === "number" &&
      Number.isFinite(spaceBetweenSlots) &&
      spaceBetweenSlots > LENGTH_EPSILON
    )
  ) {
    return [points]
  }

  const cumulativeLengths: number[] = [0]
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!
    const curr = points[i]!
    cumulativeLengths.push(
      cumulativeLengths[i - 1]! + Math.hypot(curr.x - prev.x, curr.y - prev.y),
    )
  }

  const totalLength = cumulativeLengths[cumulativeLengths.length - 1]!
  if (totalLength <= LENGTH_EPSILON) return []

  const stride = slotLength + spaceBetweenSlots
  const dashes: PathCutoutPoint[][] = []

  for (let start = 0; start < totalLength - LENGTH_EPSILON; start += stride) {
    const end = Math.min(start + slotLength, totalLength)
    if (end - start <= LENGTH_EPSILON) continue

    const dash: PathCutoutPoint[] = []
    for (let i = 0; i < points.length - 1; i++) {
      const segStart = cumulativeLengths[i]!
      const segEnd = cumulativeLengths[i + 1]!
      const segLen = segEnd - segStart
      if (segLen <= LENGTH_EPSILON) continue
      if (segEnd <= start + LENGTH_EPSILON) continue
      if (segStart >= end - LENGTH_EPSILON) break

      const p0 = points[i]!
      const p1 = points[i + 1]!
      const t0 = Math.max(0, (start - segStart) / segLen)
      const t1 = Math.min(1, (end - segStart) / segLen)

      const a: PathCutoutPoint = {
        x: p0.x + (p1.x - p0.x) * t0,
        y: p0.y + (p1.y - p0.y) * t0,
      }
      const b: PathCutoutPoint = {
        x: p0.x + (p1.x - p0.x) * t1,
        y: p0.y + (p1.y - p0.y) * t1,
      }

      const last = dash[dash.length - 1]
      if (!last || Math.hypot(a.x - last.x, a.y - last.y) > LENGTH_EPSILON) {
        dash.push(a)
      }
      const prevAfterA = dash[dash.length - 1]
      if (
        !prevAfterA ||
        Math.hypot(b.x - prevAfterA.x, b.y - prevAfterA.y) > LENGTH_EPSILON
      ) {
        dash.push(b)
      }
    }

    if (dash.length >= 2) {
      dashes.push(dash)
    }
  }

  return dashes
}
