import { expect, test } from "bun:test"
import { CircuitJsonToKicadSchConverter } from "lib"
import { Circuit } from "tscircuit"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"
import { takeCircuitJsonSnapshot } from "../../fixtures/take-circuit-json-snapshot"
import { takeKicadSnapshot } from "../../fixtures/take-kicad-snapshot"

const groundPins = Array.from({ length: 32 }, (_, index) => index + 1)

test("repro35: the ground wires of a chip push the pins of unconnected parts", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board routingDisabled>
      <chip
        name="U1"
        schY={2}
        schPinArrangement={{
          bottomSide: { direction: "left-to-right", pins: groundPins },
        }}
      />
      <netlabel
        net="GND"
        schY={0.2}
        anchorSide="top"
        connectsTo={groundPins.map((pin) => `U1.pin${pin}`)}
      />
      <resistor name="R1" resistance="10k" schX={4.2} schY={0.2} />
      <chip
        name="U2"
        schX={5.8}
        schY={0.2}
        schPinArrangement={{
          rightSide: {
            direction: "top-to-bottom",
            pins: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
          },
        }}
        connections={{
          pin1: "net.SDA",
          pin2: "net.SCL",
          pin3: "net.TX",
          pin4: "net.RX",
          pin5: "net.USB1_EN",
          pin6: "net.USB2_EN",
          pin7: "net.USB3_EN",
          pin8: "net.CAM_EN",
          pin9: "net.AUX_EN",
          pin10: "net.RESET",
        }}
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()
  const schematic = converter.getOutput()
  const getPinHeights = (reference: string) => {
    const { libraryId } = schematic.symbols.find((symbol) =>
      symbol.properties.some(
        ({ key, value }) => key === "Reference" && value === reference,
      ),
    )!
    return schematic
      .libSymbols!.symbols.find((symbol) => symbol.libraryId === libraryId)!
      .subSymbols.flatMap((unit) => unit.pins)
      .map((pin) => pin.at!.y)
  }

  // BUG: R1 is not connected to U1, but its pins are 8.89 mm below its body.
  expect(getPinHeights("R1")).toEqual([-8.89, -8.89])

  // BUG: U2's pins are 3 mm apart in tscircuit. In KiCad there is a hole after
  // pin 4, and pins 5 to 10 are squashed. U2 is not connected to U1.
  const u2Pins = getPinHeights("U2")
  const pinGaps = u2Pins
    .slice(1)
    .map((height, index) => Number((u2Pins[index]! - height).toFixed(2)))
  expect(pinGaps).toEqual([
    3.81, 2.54, 2.54, 12.7, 1.27, 1.27, 1.27, 1.27, 1.27,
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
