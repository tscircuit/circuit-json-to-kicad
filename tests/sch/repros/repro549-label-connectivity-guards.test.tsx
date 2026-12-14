import { expect, test } from "bun:test"
import { CircuitJsonToKicadSchConverter } from "lib"
import { getDisconnectedNetCircuit } from "../../fixtures/get-disconnected-net-circuit"
import { exportNativeSchematicNets } from "../../fixtures/export-native-schematic-nets"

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
