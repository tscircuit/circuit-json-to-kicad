import { expect, test } from "bun:test"
import { CircuitJsonToKicadSchConverter } from "lib"
import { Circuit } from "tscircuit"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"
import { takeCircuitJsonSnapshot } from "../../fixtures/take-circuit-json-snapshot"
import { takeKicadSnapshot } from "../../fixtures/take-kicad-snapshot"

test("repro36: a wire crossing above two capacitors slants their legs", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board routingDisabled>
      <capacitor name="C1" capacitance="0.1uF" schOrientation="vertical" />
      <netlabel net="VCC" schY={1.2} anchorSide="bottom" connectsTo="C1.pin1" />
      <netlabel net="GND" schY={-0.8} anchorSide="top" connectsTo="C1.pin2" />

      <capacitor
        name="C2"
        capacitance="4.7uF"
        schOrientation="vertical"
        schX={1.6}
      />
      <netlabel
        net="VCC"
        schX={1.6}
        schY={1.2}
        anchorSide="bottom"
        connectsTo="C2.pin1"
      />
      <netlabel
        net="GND"
        schX={1.6}
        schY={-0.8}
        anchorSide="top"
        connectsTo="C2.pin2"
      />

      <resistor name="R1" resistance="10k" schX={-1.4} schY={0.7} />
      <resistor name="R2" resistance="10k" schX={3} schY={0.7} />
      <trace from="R1.pin2" to="R2.pin1" />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()

  const converter = new CircuitJsonToKicadSchConverter(circuitJson, {
    paperSize: { name: "A5", width: 210, height: 148 },
  })
  converter.runUntilFinished()
  const schematic = converter.getOutput()
  const legOffsets = ["C1", "C2"].map((reference) => {
    const capacitor = schematic.symbols.find((symbol) =>
      symbol.properties.some(
        ({ key, value }) => key === "Reference" && value === reference,
      ),
    )!
    return schematic
      .libSymbols!.symbols.find(
        ({ libraryId }) => libraryId === capacitor.libraryId,
      )!
      .subSymbols.flatMap((unit) => unit.pins)
      .map((pin) => pin.at!.x)
  })

  // BUG: the legs end 1.27 mm to the right of the capacitor they belong to.
  expect(legOffsets).toEqual([
    [1.27, 1.27],
    [1.27, 1.27],
  ])

  const kicadSnapshot = await takeKicadSnapshot({
    kicadFileContent: converter.getOutputString(),
    kicadFileType: "sch",
  })
  expect(kicadSnapshot.exitCode).toBe(0)

  expect(
    stackCircuitJsonKicadPngs(
      await takeCircuitJsonSnapshot({ circuitJson, outputType: "schematic" }),
      kicadSnapshot.generatedFileContent["temp_file.png"]!,
    ),
  ).toMatchPngSnapshot(import.meta.path)
}, 10_000)
