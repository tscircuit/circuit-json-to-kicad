import { expect, test } from "bun:test"
import { CircuitJsonToKicadSchConverter } from "lib"
import { getDisconnectedNetCircuit } from "../../fixtures/get-disconnected-net-circuit"
import { exportNativeSchematicNets } from "../../fixtures/export-native-schematic-nets"
import { readSchematicErc } from "../../fixtures/read-schematic-erc"

test("repro549: annotations and ambiguous source names do not create connections", async () => {
  const generated = await getDisconnectedNetCircuit()
  const source = generated.find(
    (row) =>
      row.type === "source_trace" && row.connected_source_port_ids.length === 2,
  )!
  if (source.type !== "source_trace") throw new Error("Missing source trace")
  const net = generated.find((row) => row.type === "source_net")!
  const text = generated.find(
    (row) =>
      row.type === "schematic_text" &&
      row.source_trace_id === source.source_trace_id,
  )!
  if (
    source.type !== "source_trace" ||
    net.type !== "source_net" ||
    text.type !== "schematic_text"
  )
    throw new Error("Missing fixture metadata")

  const annotated = [
    ...generated,
    { ...text, schematic_text_id: "annotation", text: "diagnostic note" },
  ]
  const converter = new CircuitJsonToKicadSchConverter(annotated)
  converter.runUntilFinished()
  expect(
    converter.ctx.kicadSch!.texts.some(
      (row) => row.value === "diagnostic note",
    ),
  ).toBe(true)
  expect(converter.ctx.kicadSch!.labels.map((label) => label.value)).toEqual([
    "SIGNAL",
    "SIGNAL",
  ])

  const ambiguous = generated.filter((row) => row !== text)
  ambiguous.push({ ...net, source_net_id: "alias_net", name: "OTHER_SIGNAL" })
  const ambiguousConverter = new CircuitJsonToKicadSchConverter(ambiguous)
  ambiguousConverter.runUntilFinished()
  expect(
    ambiguousConverter.ctx.kicadSch!.labels.map((label) => label.value),
  ).toEqual(["SIGNAL"])
  const nets = await exportNativeSchematicNets(ambiguous)
  expect(
    nets.filter(
      (row) => row.pins.includes("R1.2") || row.pins.includes("R3.1"),
    ),
  ).toEqual([
    { name: "/SIGNAL", pins: ["R3.1"] },
    { name: "Net-(R1-Pad2)", pins: ["R1.2", "R2.1"] },
  ])
}, 30_000)

test("repro549: inline stub trimming preserves a power symbol at its endpoint", async () => {
  const circuitJson = await getDisconnectedNetCircuit()
  const component = circuitJson.find(
    (row) => row.type === "source_component" && row.name === "R3",
  )!
  if (component.type !== "source_component") throw new Error("Missing R3")
  const port = circuitJson.find(
    (row) =>
      row.type === "source_port" &&
      row.source_component_id === component.source_component_id &&
      row.pin_number === 1,
  )!
  if (port.type !== "source_port") throw new Error("Missing R3.1")
  const source = circuitJson.find(
    (row) =>
      row.type === "source_trace" &&
      row.connected_source_port_ids.includes(port.source_port_id),
  )!
  if (source.type !== "source_trace") throw new Error("Missing source trace")
  const wire = circuitJson.find(
    (row) =>
      row.type === "schematic_trace" &&
      row.source_trace_id === source.source_trace_id,
  )!
  const schematicPort = circuitJson.find(
    (row) =>
      row.type === "schematic_port" &&
      row.source_port_id === port.source_port_id,
  )!
  const net = circuitJson.find((row) => row.type === "source_net")!
  if (
    wire.type !== "schematic_trace" ||
    schematicPort.type !== "schematic_port" ||
    net.type !== "source_net"
  )
    throw new Error("Missing stub metadata")
  const edge = wire.edges[0]!
  const anchor =
    Math.hypot(
      edge.from.x - schematicPort.center.x,
      edge.from.y - schematicPort.center.y,
    ) > 1e-6
      ? edge.from
      : edge.to
  circuitJson.push({
    type: "schematic_net_label",
    schematic_net_label_id: "protected_power",
    source_net_id: net.source_net_id,
    text: net.name,
    symbol_name: "rail_down",
    anchor_position: anchor,
    center: anchor,
    anchor_side: "top",
  })

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()
  // Only the three intentionally unused resistor pins may be disconnected.
  // A netlist alone misses the extra, detached power pin because its implicit
  // global name can still merge the local labels into the intended net.
  const erc = await readSchematicErc(converter.getOutputString())
  expect(erc.filter((type) => type === "pin_not_connected")).toHaveLength(3)
  expect(await exportNativeSchematicNets(circuitJson)).toContainEqual({
    name: "SIGNAL",
    pins: ["R1.2", "R2.1", "R3.1"],
  })
}, 30_000)
