import type { CircuitJson } from "circuit-json"
import type { KicadSch } from "kicadts"
import { Wire, Pts, Xy, Stroke, Junction, Uuid } from "kicadts"
import { transformSchematicConnectionPoint } from "./utils/schematicCoordinates"
import { ConverterStage, type ConverterContext } from "../../types"

const DEFAULT_LINE_WIDTH_MM = 0.254

const SPLIT_EPSILON = 1e-6

type EdgePoint = { x: number; y: number }

/**
 * Split an axis-aligned edge at every point that lies strictly inside it
 */
export const splitEdgeAtPoints = (
  edge: { from: EdgePoint; to: EdgePoint },
  points: EdgePoint[],
): Array<{ from: EdgePoint; to: EdgePoint }> => {
  const { from, to } = edge
  const isVertical = Math.abs(from.x - to.x) < SPLIT_EPSILON
  const isHorizontal = Math.abs(from.y - to.y) < SPLIT_EPSILON
  if (!isVertical && !isHorizontal) return [edge]

  const along = (p: EdgePoint) => (isVertical ? p.y : p.x)
  const lo = Math.min(along(from), along(to))
  const hi = Math.max(along(from), along(to))
  const interior = points
    .filter((p) =>
      isVertical
        ? Math.abs(p.x - from.x) < SPLIT_EPSILON
        : Math.abs(p.y - from.y) < SPLIT_EPSILON,
    )
    .filter(
      (p) => along(p) > lo + SPLIT_EPSILON && along(p) < hi - SPLIT_EPSILON,
    )
    .map((p) => (isVertical ? { x: from.x, y: p.y } : { x: p.x, y: from.y }))
    .sort((a, b) =>
      along(from) <= along(to) ? along(a) - along(b) : along(b) - along(a),
    )
  if (interior.length === 0) return [edge]

  const stops = [from, ...interior, to]
  const result: Array<{ from: EdgePoint; to: EdgePoint }> = []
  for (let i = 0; i < stops.length - 1; i++) {
    result.push({ from: stops[i]!, to: stops[i + 1]! })
  }
  return result
}

/**
 * Adds schematic traces (wires) and junctions to the schematic
 */
export class AddSchematicTracesStage extends ConverterStage<
  CircuitJson,
  KicadSch
> {
  override _step(): void {
    const { kicadSch, db } = this.ctx

    if (!kicadSch) {
      throw new Error("KicadSch instance not initialized in context")
    }

    // Get all schematic traces
    const schematicTraces = db.schematic_trace.list()

    if (schematicTraces.length === 0) {
      this.finished = true
      return
    }

    const wires: Wire[] = []
    const junctions: Junction[] = []

    // Net labels can be anchored partway along a trace edge. KiCad only
    // connects a power symbol's pin at a wire endpoint, so split edges there.
    const labelAnchors = db.schematic_net_label
      .list()
      .map((label) => label.anchor_position)
      .filter((p): p is { x: number; y: number } => Boolean(p))

    // Process each trace
    for (const schematicTrace of schematicTraces) {
      // Add wires for each edge in the trace
      for (const edge of schematicTrace.edges) {
        for (const subEdge of splitEdgeAtPoints(edge, labelAnchors)) {
          wires.push(this.createWireFromEdge(subEdge))
        }
      }

      // Add junctions at junction points
      for (const junction of schematicTrace.junctions) {
        const kicadJunction = this.createJunction(junction)
        junctions.push(kicadJunction)
      }
    }

    // Add wires and junctions to the schematic
    kicadSch.wires = wires
    kicadSch.junctions = junctions

    this.finished = true
  }

  /**
   * Create a KiCad wire from a schematic trace edge
   */
  private createWireFromEdge(edge: any): Wire {
    const wire = new Wire()

    if (!this.ctx.c2kMatSch) {
      throw new Error(
        "Schematic transformation matrix not initialized in context",
      )
    }

    // Transform circuit-json coordinates to KiCad coordinates using c2kMatSch
    const from = transformSchematicConnectionPoint({
      transform: this.ctx.c2kMatSch,
      point: {
        x: edge.from.x,
        y: edge.from.y,
      },
      grid: this.ctx.schematicConnectionGrid,
    })
    const to = transformSchematicConnectionPoint({
      transform: this.ctx.c2kMatSch,
      point: {
        x: edge.to.x,
        y: edge.to.y,
      },
      grid: this.ctx.schematicConnectionGrid,
    })

    const x1 = from.x
    const y1 = from.y
    const x2 = to.x
    const y2 = to.y

    // Create points for the wire
    const pts = new Pts([new Xy(x1, y1), new Xy(x2, y2)])
    wire.points = pts

    // Create stroke for the wire
    const stroke = new Stroke()
    stroke.width = DEFAULT_LINE_WIDTH_MM
    stroke.type = "default"
    wire.stroke = stroke

    // Generate UUID for the wire
    wire.uuid = crypto.randomUUID()

    return wire
  }

  /**
   * Create a KiCad junction from a circuit-json junction point
   */
  private createJunction(junction: { x: number; y: number }): Junction {
    if (!this.ctx.c2kMatSch) {
      throw new Error(
        "Schematic transformation matrix not initialized in context",
      )
    }

    // Transform circuit-json coordinates to KiCad coordinates using c2kMatSch
    const { x, y } = transformSchematicConnectionPoint({
      transform: this.ctx.c2kMatSch,
      point: {
        x: junction.x,
        y: junction.y,
      },
      grid: this.ctx.schematicConnectionGrid,
    })

    const kicadJunction = new Junction({
      at: [x, y],
      diameter: 0, // 0 means use default diameter
    })

    // Generate UUID for the junction
    kicadJunction.uuid = crypto.randomUUID()

    return kicadJunction
  }

  override getOutput(): KicadSch {
    return this.ctx.kicadSch!
  }
}
