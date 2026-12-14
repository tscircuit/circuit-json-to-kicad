import type { Point } from "circuit-json"
import { toSchematicInternalUnits } from "./schematicCoordinates"
import {
  isPointOnSchematicSegment,
  type SchematicWireSegment,
} from "./schematicWireGeometry"

type SchematicConnectionKey = `${number},${number}`

function getConnectionKey(point: Point): SchematicConnectionKey {
  return `${toSchematicInternalUnits(point.x)},${toSchematicInternalUnits(point.y)}`
}

/** Crossings connect only at a shared endpoint or an explicit junction. */
export function getSchematicWireIslands({
  segments,
  junctions,
}: {
  segments: SchematicWireSegment[]
  junctions: Point[]
}): SchematicWireSegment[][] {
  const segmentsByContact = new Map<
    SchematicConnectionKey,
    SchematicWireSegment[]
  >()
  const contactsBySegment = new Map<
    SchematicWireSegment,
    SchematicConnectionKey[]
  >()
  for (const segment of segments) {
    const contacts = [
      segment.from,
      segment.to,
      ...junctions.filter((point) =>
        isPointOnSchematicSegment({ point, ...segment }),
      ),
    ].map(getConnectionKey)
    contactsBySegment.set(segment, contacts)
    for (const contact of contacts) {
      const neighbors = segmentsByContact.get(contact) ?? []
      neighbors.push(segment)
      segmentsByContact.set(contact, neighbors)
    }
  }

  const remaining = new Set(segments)
  const islands: SchematicWireSegment[][] = []
  for (const segment of remaining) {
    const island = [segment]
    remaining.delete(segment)
    for (const current of island) {
      for (const contact of contactsBySegment.get(current)!) {
        for (const neighbor of segmentsByContact.get(contact)!) {
          if (remaining.delete(neighbor)) island.push(neighbor)
        }
      }
    }
    islands.push(island)
  }
  return islands
}
