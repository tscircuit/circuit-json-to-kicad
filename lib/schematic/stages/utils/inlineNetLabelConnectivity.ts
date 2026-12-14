import type { CircuitJsonUtilObjects } from "@tscircuit/circuit-json-util"
import type { Point, SchematicText } from "circuit-json"
import { Label, TextEffectsJustify, Xy } from "kicadts"
import { applyToPoint } from "transformation-matrix"
import type { ConverterContext } from "../../../types"
import { createTextEffects } from "../symbols-stage-converters/createTextEffects"
import {
  toSchematicInternalUnits,
  transformSchematicConnectionPoint,
} from "./schematicCoordinates"

const EPSILON = 1e-7

function project(point: Point, from: Point, to: Point): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const lengthSquared = dx * dx + dy * dy
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared,
          ),
        )
  return { x: from.x + t * dx, y: from.y + t * dy }
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const onSegment = (point: Point, from: Point, to: Point) =>
  distance(point, project(point, from, to)) < EPSILON

/** Never guess a name when source nets alias different names onto one key. */
function getNetNamesByConnectivityKey(db: CircuitJsonUtilObjects) {
  const names = new Map<string, Set<string>>()
  const add = (key: string | undefined, name: string | undefined) => {
    if (!key || !name) return
    const values = names.get(key) ?? new Set<string>()
    values.add(name)
    names.set(key, values)
  }
  for (const net of db.source_net.list()) {
    add(net.subcircuit_connectivity_map_key, net.name)
  }
  for (const trace of db.source_trace.list()) {
    for (const id of trace.connected_source_net_ids) {
      add(trace.subcircuit_connectivity_map_key, db.source_net.get(id)?.name)
    }
  }
  return names
}

/** Legacy core placed text above the wire; KiCad needs an electrical anchor. */
export function findInlineLabelAttachment(
  text: SchematicText,
  db: CircuitJsonUtilObjects,
): Point | undefined {
  const source =
    text.source_trace_id && db.source_trace.get(text.source_trace_id)
  if (!source) return undefined
  const names = source.subcircuit_connectivity_map_key
    ? getNetNamesByConnectivityKey(db).get(
        source.subcircuit_connectivity_map_key,
      )
    : new Set(
        source.connected_source_net_ids.map(
          (id) => db.source_net.get(id)?.name,
        ),
      )
  if (names?.size && !names.has(text.text)) return undefined

  let attachment: Point | undefined
  let closest = Number.POSITIVE_INFINITY
  for (const trace of db.schematic_trace.list()) {
    if (
      trace.source_trace_id !== source.source_trace_id &&
      (!source.subcircuit_connectivity_map_key ||
        trace.subcircuit_connectivity_map_key !==
          source.subcircuit_connectivity_map_key)
    )
      continue
    for (const edge of trace.edges) {
      const candidate = project(text.position, edge.from, edge.to)
      const d = distance(text.position, candidate)
      if (d < closest) {
        closest = d
        attachment = candidate
      }
    }
  }
  // Allow the old half-font-height offset, without turning distant annotations
  // into labels or snapping them onto an unrelated wire.
  return closest <= text.font_size / 2 + EPSILON ? attachment : undefined
}

/** Name coalesced wire islands, and remove wire tails beyond inline labels. */
export function completeInlineNetLabels(
  ctx: ConverterContext,
  fontSize: number,
) {
  const { db, kicadSch, c2kMatSch, schematicConnectionGrid } = ctx
  if (!kicadSch || !c2kMatSch) return
  const transform = (point: Point) =>
    transformSchematicConnectionPoint({
      transform: c2kMatSch,
      point,
      grid: schematicConnectionGrid,
    })
  const names = getNetNamesByConnectivityKey(db)
  const labels = kicadSch.labels
  const inlineKeys = new Set<string>()
  for (const text of db.schematic_text.list()) {
    const source =
      text.source_trace_id && db.source_trace.get(text.source_trace_id)
    const key = source && source.subcircuit_connectivity_map_key
    if (
      key &&
      names.get(key)?.size === 1 &&
      names.get(key)?.has(text.text) &&
      findInlineLabelAttachment(text, db)
    )
      inlineKeys.add(key)
  }

  // Coalesced traces may have synthetic source_trace_id values. Their source
  // connectivity key still identifies the named net shared with a remote stub.
  for (const trace of db.schematic_trace.list()) {
    const key = trace.subcircuit_connectivity_map_key
    if (!key || !inlineKeys.has(key)) continue
    const name = names.get(key)!.values().next().value!
    const edges = trace.edges.map(({ from, to }) => ({
      from: transform(from),
      to: transform(to),
    }))
    if (
      !edges.length ||
      [...labels, ...kicadSch.globalLabels].some(
        (label) =>
          label.value === name &&
          label.at &&
          edges.some((edge) => onSegment(label.at!, edge.from, edge.to)),
      )
    )
      continue
    const { from, to } = edges[0]!
    // Leave one native grid interval for the pin number at the chosen endpoint.
    const gridInterval = 1.27
    const inset =
      schematicConnectionGrid &&
      distance(from, to) >= 2 * gridInterval &&
      (from.x === to.x || from.y === to.y)
        ? gridInterval
        : 0
    const attachment = {
      x: from.x + Math.sign(to.x - from.x) * inset,
      y: from.y + Math.sign(to.y - from.y) * inset,
    }
    const effects = createTextEffects(fontSize, false)
    effects.justify = new TextEffectsJustify({
      horizontal: (from.x === to.x ? to.y < from.y : to.x > from.x)
        ? "left"
        : "right",
      vertical: "bottom",
    })
    labels.push(
      new Label({
        value: name,
        at: [attachment.x, attachment.y, from.x === to.x ? 90 : 0],
        effects,
        uuid: crypto.randomUUID(),
      }),
    )
  }

  kicadSch.labels = labels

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
    return [transform(port.center)]
  })
  // Power-symbol pins have no schematic_port. Their supplied attachment is
  // still an electrical contact, even before the net-label stage emits them.
  pinPositions.push(
    ...db.schematic_net_label
      .list()
      .map((label) => transform(label.anchor_position ?? label.center)),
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
      if (!onSegment(label.at, from, to)) continue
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
              onSegment(
                endpoint,
                other.points.points[0]!,
                other.points.points[1]!,
              ),
          ),
      )
      if (dangling.length !== 1) continue
      const endpoint = dangling[0]!
      // A free end can still have a connected branch, pin or another label
      // between it and this attachment. Never discard that geometry.
      const onTail = (point: Point) =>
        distance(point, label.at!) > EPSILON &&
        onSegment(point, endpoint, label.at!)
      if (
        pinPositions.some(onTail) ||
        kicadSch.junctions.some(
          (junction) => junction.at && onTail(junction.at),
        ) ||
        [...labels, ...kicadSch.globalLabels].some(
          (other) => other.at && onTail(other.at),
        ) ||
        wires.some(
          (other) =>
            other !== wire &&
            other.points?.points.some(
              (point) => point instanceof Xy && onTail(point),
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
