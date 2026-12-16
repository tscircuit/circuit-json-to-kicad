import { expect, test } from "bun:test"
import { CircuitJsonToKicadSchConverter } from "lib"
import { Circuit } from "tscircuit"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"
import { takeCircuitJsonSnapshot } from "../../fixtures/take-circuit-json-snapshot"
import { takeKicadSnapshot } from "../../fixtures/take-kicad-snapshot"

const pins = Array.from({ length: 32 }, (_, index) => index + 1)

test("repro35: the ground wires of a chip bend the legs of an unconnected resistor", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board routingDisabled>
      <chip
        name="U1"
        schY={2}
        schPinArrangement={{
          bottomSide: { direction: "left-to-right", pins },
        }}
      />
      <netlabel
        net="GND"
        schY={0.2}
        anchorSide="top"
        connectsTo={pins.map((pin) => `U1.pin${pin}`)}
      />
      <resistor name="R1" resistance="10k" schX={4.5} schY={0.2} />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()

  // BUG: R1 is not connected to U1, but its pins are 8.89 mm below its body.
  const resistor = converter
    .getOutput()
    .libSymbols!.symbols.find((symbol) =>
      symbol.libraryId?.startsWith("Device:boxresistor"),
    )!
  expect(
    resistor.subSymbols.flatMap((unit) => unit.pins).map((pin) => pin.at!.y),
  ).toEqual([-8.89, -8.89])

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
