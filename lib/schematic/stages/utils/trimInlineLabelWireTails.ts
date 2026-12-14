import type { Point } from "circuit-json"
import { Xy } from "kicadts"
import { applyToPoint } from "transformation-matrix"
import type { ConverterContext } from "../../../types"
import {
  toSchematicInternalUnits,
  transformSchematicConnectionPoint,
} from "./schematicCoordinates"
import { isPointOnSchematicSegment } from "./schematicWireGeometry"

const EPSILON = 1e-7
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

function isPointOnTail({
  point,
  endpoint,
  anchor,
}: {
  point: Point
  endpoint: Point
  anchor: Point
}): boolean {
  return (
    distance(point, anchor) > EPSILON &&
    isPointOnSchematicSegment({ point, from: endpoint, to: anchor })
  )
}

export function trimInlineLabelWireTails(ctx: ConverterContext): void {
  const { db, kicadSch, c2kMatSch, schematicConnectionGrid } = ctx
  if (!kicadSch || !c2kMatSch) return
  const labels = kicadSch.labels
  // Core draws a stub under the whole word. In KiCad the label's supplied
  // attachment is the electrical endpoint, so the unused tail must end there.
  // Keep the label's text position and justification intact.
  if (labels.length === 0) return
  const pinPositions = db.schematic_port.list().flatMap((port) => {
    const position = applyToPoint(c2kMatSch, port.center)
    // Hidden or other-sheet representations do not have a contact on this grid.
    if (
      schematicConnectionGrid &&
      (!schematicConnectionGrid.x.has(toSchematicInternalUnits(position.x)) ||
        !schematicConnectionGrid.y.has(toSchematicInternalUnits(position.y)))
    )
      return []
    return [
      transformSchematicConnectionPoint({
        transform: c2kMatSch,
        point: port.center,
        grid: schematicConnectionGrid,
      }),
    ]
  })
  // Power-symbol pins have no schematic_port. Their supplied attachment is
  // still an electrical contact, even before the net-label stage emits them.
  pinPositions.push(
    ...db.schematic_net_label.list().map((label) =>
      transformSchematicConnectionPoint({
        transform: c2kMatSch,
        point: label.anchor_position ?? label.center,
        grid: schematicConnectionGrid,
      }),
    ),
  )
  const wires = kicadSch.wires
  const removedWires = new Set<(typeof wires)[number]>()
  for (const label of labels) {
    if (!label.at) continue
    for (const wire of wires) {
      const allPoints = wire.points?.points
      if (
        !allPoints ||
        allPoints.length !== 2 ||
        !allPoints.every((point) => point instanceof Xy)
      )
        continue
      const points = allPoints as [Xy, Xy]
      const [from, to] = points
      if (!isPointOnSchematicSegment({ point: label.at, from, to })) continue
      const dangling = points.filter(
        (endpoint) =>
          distance(endpoint, label.at!) > EPSILON &&
          !pinPositions.some((pin) => distance(pin, endpoint) < EPSILON) &&
          ![...labels, ...kicadSch.globalLabels].some(
            (other) => other.at && distance(other.at, endpoint) < EPSILON,
          ) &&
          !wires.some(
            (other) =>
              other !== wire &&
              other.points?.points.length === 2 &&
              other.points.points[0] instanceof Xy &&
              other.points.points[1] instanceof Xy &&
              isPointOnSchematicSegment({
                point: endpoint,
                from: other.points.points[0]!,
                to: other.points.points[1]!,
              }),
          ),
      )
      if (dangling.length !== 1) continue
      const endpoint = dangling[0]!
      // A free end can still have a connected branch, pin or another label
      // between it and this attachment. Never discard that geometry.
      if (
        pinPositions.some((point) =>
          isPointOnTail({ point, endpoint, anchor: label.at! }),
        ) ||
        kicadSch.junctions.some(
          (junction) =>
            junction.at &&
            isPointOnTail({ point: junction.at, endpoint, anchor: label.at! }),
        ) ||
        [...labels, ...kicadSch.globalLabels].some(
          (other) =>
            other.at &&
            isPointOnTail({ point: other.at, endpoint, anchor: label.at! }),
        ) ||
        wires.some(
          (other) =>
            other !== wire &&
            other.points?.points.some(
              (point) =>
                point instanceof Xy &&
                isPointOnTail({ point, endpoint, anchor: label.at! }),
            ),
        )
      )
        continue
      const index = points.indexOf(endpoint)
      points[index] = new Xy(label.at.x, label.at.y)
      if (distance(points[0], points[1]) < EPSILON) removedWires.add(wire)
    }
  }
  kicadSch.wires = wires.filter((wire) => !removedWires.has(wire))
}
