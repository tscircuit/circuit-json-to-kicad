import { expect, test } from "bun:test"
import { CircuitJsonToKicadSchConverter } from "lib"
import { exportNativeSchematicNets } from "../../fixtures/export-native-schematic-nets"
import { getDisconnectedNetCircuit } from "../../fixtures/get-disconnected-net-circuit"
import { readSchematicErc } from "../../fixtures/read-schematic-erc"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"
import { takeCircuitJsonSnapshot } from "../../fixtures/take-circuit-json-snapshot"
import { takeKicadSnapshot } from "../../fixtures/take-kicad-snapshot"

test("repro549: legacy text offsets do not disconnect inline net labels", async () => {
  const circuitJson = (await getDisconnectedNetCircuit()).map((row) => {
    if (row.type !== "schematic_text") return row
    // @tscircuit/core 0.0.1892 (the reported version) placed text half a
    // font-height above the wire, using center/right rather than bottom anchors.
    return {
      ...row,
      anchor:
        row.anchor === "bottom_right"
          ? ("right" as const)
          : ("center" as const),
      position: { x: row.position.x, y: row.position.y + row.font_size / 2 },
    }
  })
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
