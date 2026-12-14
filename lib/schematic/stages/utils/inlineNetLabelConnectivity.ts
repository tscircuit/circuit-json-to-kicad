import type { CircuitJsonUtilObjects } from "@tscircuit/circuit-json-util"
import type {
  Point,
  SchematicText,
  SchematicTrace,
  SourceNet,
} from "circuit-json"
import { Label, TextEffectsJustify } from "kicadts"
import type { ConverterContext } from "../../../types"
import { createTextEffects } from "../symbols-stage-converters/createTextEffects"
import { getSchematicWireIslands } from "./getSchematicWireIslands"
import {
  isPointOnSchematicSegment,
  projectPointOntoSegment,
  type SchematicWireSegment,
} from "./schematicWireGeometry"
import { transformSchematicConnectionPoint } from "./schematicCoordinates"
import { trimInlineLabelWireTails } from "./trimInlineLabelWireTails"

const EPSILON = 1e-7

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

type ConnectivityKey = NonNullable<
  SchematicTrace["subcircuit_connectivity_map_key"]
>
type NetName = SourceNet["name"]

function addNetName(
  {
    key,
    name,
  }: { key: ConnectivityKey | undefined; name: NetName | undefined },
  names: Map<ConnectivityKey, Set<NetName>>,
): void {
  if (!key || !name) return
  const netNames = names.get(key) ?? new Set<NetName>()
  netNames.add(name)
  names.set(key, netNames)
}

/** Never guess a name when source nets alias different names onto one key. */
function getNetNamesByConnectivityKey(
  db: CircuitJsonUtilObjects,
): Map<ConnectivityKey, Set<NetName>> {
  const names = new Map<ConnectivityKey, Set<NetName>>()
  for (const net of db.source_net.list()) {
    addNetName(
      { key: net.subcircuit_connectivity_map_key, name: net.name },
      names,
    )
  }
  for (const trace of db.source_trace.list()) {
    for (const id of trace.connected_source_net_ids) {
      addNetName(
        {
          key: trace.subcircuit_connectivity_map_key,
          name: db.source_net.get(id)?.name,
        },
        names,
      )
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
      const candidate = projectPointOntoSegment({
        point: text.position,
        ...edge,
      })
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
  { fontSize }: { fontSize: number },
  ctx: ConverterContext,
): void {
  const { db, kicadSch, c2kMatSch, schematicConnectionGrid } = ctx
  if (!kicadSch || !c2kMatSch) return
  const names = getNetNamesByConnectivityKey(db)
  const labels = kicadSch.labels
  const inlineKeys = new Set<ConnectivityKey>()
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

  const segmentsByConnectivityKey = new Map<
    ConnectivityKey,
    SchematicWireSegment[]
  >()
  for (const trace of db.schematic_trace.list()) {
    const key = trace.subcircuit_connectivity_map_key
    if (!key || !inlineKeys.has(key)) continue
    const segments = segmentsByConnectivityKey.get(key) ?? []
    segments.push(
      ...trace.edges.map(({ from, to }) => ({
        from: transformSchematicConnectionPoint({
          transform: c2kMatSch,
          point: from,
          grid: schematicConnectionGrid,
        }),
        to: transformSchematicConnectionPoint({
          transform: c2kMatSch,
          point: to,
          grid: schematicConnectionGrid,
        }),
      })),
    )
    segmentsByConnectivityKey.set(key, segments)
  }
  const junctions = kicadSch.junctions.flatMap((junction) =>
    junction.at ? [junction.at] : [],
  )
  // A trace record may cover only one branch of an already-labeled wire island.
  // Only disconnected islands need an additional electrical label.
  for (const [key, segments] of segmentsByConnectivityKey) {
    const name = names.get(key)!.values().next().value!
    for (const edges of getSchematicWireIslands({ segments, junctions })) {
      if (
        !edges.length ||
        [...labels, ...kicadSch.globalLabels].some(
          (label) =>
            label.value === name &&
            label.at &&
            edges.some((edge) =>
              isPointOnSchematicSegment({ point: label.at!, ...edge }),
            ),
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
      const isVertical = from.x === to.x
      const justifyLeft = isVertical ? to.y < from.y : to.x > from.x
      const effects = createTextEffects(fontSize, false)
      effects.justify = new TextEffectsJustify({
        horizontal: justifyLeft ? "left" : "right",
        vertical: "bottom",
      })
      labels.push(
        new Label({
          value: name,
          at: [attachment.x, attachment.y, isVertical ? 90 : 0],
          effects,
          uuid: crypto.randomUUID(),
        }),
      )
    }
  }

  kicadSch.labels = labels

  trimInlineLabelWireTails(ctx)
}
