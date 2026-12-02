import { expect, test } from "bun:test"
import { CircuitJsonToKicadSchConverter } from "lib"
import { exportNativeSchematicNets } from "../../fixtures/export-native-schematic-nets"
import { getDisconnectedNetCircuit } from "../../fixtures/get-disconnected-net-circuit"
import { readSchematicErc } from "../../fixtures/read-schematic-erc"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"
import { takeCircuitJsonSnapshot } from "../../fixtures/take-circuit-json-snapshot"
import { takeKicadSnapshot } from "../../fixtures/take-kicad-snapshot"

test("repro549: an unlabeled coalesced wire joins the named stub in KiCad", async () => {
  const generated = await getDisconnectedNetCircuit()
  // Reproduce the legacy shape described in #549: the two-pin wire has a
  // synthetic trace ID and a connectivity key, but only the remote stub has text.
  const directTrace = generated.find(
    (row) =>
      row.type === "source_trace" && row.connected_source_port_ids.length === 2,
  )!
  if (directTrace.type !== "source_trace")
    throw new Error("Missing direct trace")
  const circuitJson = generated.filter(
    (row) =>
      row.type !== "schematic_text" ||
      row.source_trace_id !== directTrace.source_trace_id,
  )
  expect(
    circuitJson.filter((row) => row.type === "schematic_text"),
  ).toHaveLength(1)
  const wire = circuitJson.find((row) => row.type === "schematic_trace")!
  if (wire.type !== "schematic_trace") throw new Error("Missing coalesced wire")
  expect(
    generated.some(
      (row) =>
        row.type === "source_trace" &&
        row.source_trace_id === wire.source_trace_id,
    ),
  ).toBe(false)
  expect(wire.subcircuit_connectivity_map_key).toBeTruthy()

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()
  const output = converter.getOutputString()
  const snapshot = await takeKicadSnapshot({
    kicadFileContent: output,
    kicadFileType: "sch",
  })
  await expect(
    stackCircuitJsonKicadPngs(
      await takeCircuitJsonSnapshot({ circuitJson, outputType: "schematic" }),
      snapshot.generatedFileContent["temp_file.png"]!,
    ),
  ).toMatchPngSnapshot(import.meta.path)

  // Native membership detects splits even when ERC only warns about an isolated label.
  const nets = await exportNativeSchematicNets(circuitJson)
  expect(
    nets.filter((net) =>
      net.pins.some((pin) => ["R1.2", "R2.1", "R3.1"].includes(pin)),
    ),
  ).toEqual([{ name: "/SIGNAL", pins: ["R1.2", "R2.1", "R3.1"] }])
  const violations = await readSchematicErc(output)
  // Only the three deliberately open outer resistor pins remain disconnected.
  expect(
    violations.filter((type) => type === "pin_not_connected"),
  ).toHaveLength(3)
  expect(
    violations.filter(
      (type) => !["lib_symbol_issues", "pin_not_connected"].includes(type),
    ),
  ).toEqual([])
}, 30_000)
