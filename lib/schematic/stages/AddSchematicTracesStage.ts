import type { CircuitJson } from "circuit-json"
import type { KicadSch } from "kicadts"
import { Wire, Pts, Xy, Stroke, Junction, Uuid } from "kicadts"
import { transformSchematicConnectionPoint } from "./utils/schematicCoordinates"
import { ConverterStage, type ConverterContext } from "../../types"

const DEFAULT_LINE_WIDTH_MM = 0.254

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

    // Process each trace
    for (const schematicTrace of schematicTraces) {
      // Add wires for each edge in the trace
      for (const edge of schematicTrace.edges) {
        const wire = this.createWireFromEdge(edge)
        if (wire) wires.push(wire)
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
   * Create a KiCad wire from a schematic trace edge. Returns null when both
   * ends are placed at the same grid point, which leaves no wire to draw.
   */
  private createWireFromEdge(edge: any): Wire | null {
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
    if (x1 === x2 && y1 === y2) return null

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
