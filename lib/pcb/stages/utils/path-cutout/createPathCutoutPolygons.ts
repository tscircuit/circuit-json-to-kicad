import type { PcbCutoutPath } from "circuit-json"
import { circleToPolygon } from "../circleToPolygon"
import { getRectanglePoints } from "../getRectanglePoints"
import {
  cleanPathCutoutRoute,
  type PathCutoutPoint,
} from "./cleanPathCutoutRoute"
import { createPathSegmentPolygon } from "./createPathSegmentPolygon"
import { slicePathCutoutPolyline } from "./slicePathCutoutPolyline"

const CLOSED_EPSILON = 1e-6

/** Expands a PcbCutoutPath into closed board-space polygons for Edge.Cuts clipping. */
export const createPathCutoutPolygons = (
  cutout: PcbCutoutPath,
): PathCutoutPoint[][] => {
  if (
    typeof cutout.slot_width !== "number" ||
    !Number.isFinite(cutout.slot_width) ||
    cutout.slot_width <= 0
  ) {
    return []
  }

  if (!Array.isArray(cutout.route)) return []
  const route = cleanPathCutoutRoute(cutout.route)
  if (route.length === 0) return []

  const halfWidth = cutout.slot_width / 2
  const cornerRadius =
    typeof cutout.slot_corner_radius === "number" &&
    Number.isFinite(cutout.slot_corner_radius) &&
    cutout.slot_corner_radius > 0
      ? Math.min(cutout.slot_corner_radius, halfWidth)
      : 0

  if (route.length === 1) {
    const center = route[0]!
    return [
      getRectanglePoints({
        width: cutout.slot_width,
        height: cutout.slot_width,
        corner_radius: cornerRadius,
      }).map((point) => ({
        x: center.x + point.x,
        y: center.y + point.y,
      })),
    ]
  }

  const dashes = slicePathCutoutPolyline({
    points: route,
    slotLength: cutout.slot_length,
    spaceBetweenSlots: cutout.space_between_slots,
  })

  const polygons: PathCutoutPoint[][] = []
  for (const dash of dashes) {
    for (let i = 0; i < dash.length - 1; i++) {
      const segmentPolygon = createPathSegmentPolygon({
        from: dash[i]!,
        to: dash[i + 1]!,
        slotWidth: cutout.slot_width,
        cornerRadius,
      })
      if (segmentPolygon) {
        polygons.push(segmentPolygon)
      }
    }

    for (let i = 1; i < dash.length - 1; i++) {
      polygons.push(
        circleToPolygon(dash[i]!, halfWidth).map(([x, y]) => ({ x, y })),
      )
    }

    const first = dash[0]!
    const last = dash[dash.length - 1]!
    if (
      dash.length >= 4 &&
      Math.hypot(first.x - last.x, first.y - last.y) <= CLOSED_EPSILON
    ) {
      polygons.push(
        circleToPolygon(first, halfWidth).map(([x, y]) => ({ x, y })),
      )
    }
  }

  return polygons
}
