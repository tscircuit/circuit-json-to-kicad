import { beforeAll, expect, test } from "bun:test"
import { Circuit } from "tscircuit"
import { CircuitJsonToKicadSchConverter } from "lib"
import { exportNativeSchematicNets } from "../../fixtures/export-native-schematic-nets"
import { readSchematicErc } from "../../fixtures/read-schematic-erc"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"
import { takeCircuitJsonSnapshot } from "../../fixtures/take-circuit-json-snapshot"
import { takeKicadSnapshot } from "../../fixtures/take-kicad-snapshot"

let circuitJson: import("circuit-json").CircuitJson
let output: string
let nets: Awaited<ReturnType<typeof exportNativeSchematicNets>>
let erc: string[]

beforeAll(async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="20mm" height="15mm" routingDisabled>
      <capacitor
        name="C1"
        capacitance="10uF"
        footprint="0805"
        schX={-6}
        schRotation={90}
      />
      <resistor
        name="R4"
        resistance="5.1k"
        footprint="0402"
        schX={-7}
        schY={2}
      />
      <trace from="C1.pin2" to="net.GND" />
      <trace from="R4.pin2" to="net.GND" />
      <trace from="C1.pin2" to="R4.pin2" />
    </board>,
  )
  await circuit.renderUntilSettled()
  circuitJson = circuit.getCircuitJson()
  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()
  output = converter.getOutputString()
  nets = await exportNativeSchematicNets(circuitJson)
  erc = await readSchematicErc(output)
}, 30_000)

test("repro549 snapshot: ground symbol attached inside a wire", async () => {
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
}, 30_000)

test.failing("repro549: a mid-wire power pin joins the source net", () => {
  expect(
    nets.filter(
      (net) => net.pins.includes("C1.2") || net.pins.includes("R4.2"),
    ),
  ).toEqual([{ name: "GND", pins: ["C1.2", "R4.2"] }])
  expect(erc.filter((type) => type === "pin_not_connected")).toHaveLength(2)
})
