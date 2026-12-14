import type { Point } from "circuit-json"
import { Pts, Wire, Xy } from "kicadts"
import { toSchematicInternalUnits } from "./schematicCoordinates"

type SchematicConnectionKey = `${number},${number}`

function toInternalUnits(point: Point): Point {
  return {
    x: toSchematicInternalUnits(point.x),
    y: toSchematicInternalUnits(point.y),
  }
}

/** Symbol pins must meet wire endpoints, including after grid placement. */
export function splitWireAtPoints(wire: Wire, anchors: Point[]): Wire[] {
  const points = wire.points?.points
  if (points?.length !== 2) return [wire]
  const [from, to] = points
  if (!(from instanceof Xy) || !(to instanceof Xy)) return [wire]

  const start = toInternalUnits(from)
  const end = toInternalUnits(to)
  const dx = end.x - start.x
  const dy = end.y - start.y
  const cuts = new Map<SchematicConnectionKey, Point>()
  for (const anchor of anchors) {
    const point = toInternalUnits(anchor)
    if (
      (point.x === start.x && point.y === start.y) ||
      (point.x === end.x && point.y === end.y) ||
      point.x < Math.min(start.x, end.x) ||
      point.x > Math.max(start.x, end.x) ||
      point.y < Math.min(start.y, end.y) ||
      point.y > Math.max(start.y, end.y) ||
      BigInt(point.x - start.x) * BigInt(dy) !==
        BigInt(point.y - start.y) * BigInt(dx)
    )
      continue
    cuts.set(`${point.x},${point.y}`, anchor)
  }
  if (cuts.size === 0) return [wire]
  const ordered = [...cuts.values()].sort(
    (a, b) => (a.x - b.x) * dx + (a.y - b.y) * dy,
  )
  const stops = [from, ...ordered, to]
  return stops.slice(1).map((stop, index) => {
    const previous = stops[index]!
    const segment = new Wire()
    segment.points = new Pts([
      new Xy(previous.x, previous.y),
      new Xy(stop.x, stop.y),
    ])
    segment.stroke = wire.stroke
    segment.uuid = crypto.randomUUID()
    return segment
  })
}
