import { expect, test } from "bun:test"
import { CircuitJsonToKicadSchConverter } from "lib"
import { Circuit } from "tscircuit"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"
import { takeCircuitJsonSnapshot } from "../../fixtures/take-circuit-json-snapshot"
import { takeKicadSnapshot } from "../../fixtures/take-kicad-snapshot"

test("repro34: schematic titles are drawn larger in KiCad than in tscircuit", async () => {
  const circuit = new Circuit()

  circuit.add(
    <board width="20mm" height="10mm" routingDisabled>
      <schematicrect
        schX={-3}
        schY={0}
        width={5.6}
        height={3}
        strokeWidth={0.02}
        isDashed
      />
      <schematictext
        text="USB switch: to the hub or to the PC socket"
        schX={-5.7}
        schY={1.2}
        anchor="left"
        fontSize={0.25}
      />
      <resistor name="R1" resistance="1k" footprint="0402" schX={-3} />

      <schematicrect
        schX={3}
        schY={0}
        width={5.6}
        height={3}
        strokeWidth={0.02}
        isDashed
      />
      <schematictext
        text="Is a computer plugged in?"
        schX={0.3}
        schY={1.2}
        anchor="left"
        fontSize={0.25}
      />
      <resistor name="R2" resistance="1k" footprint="0402" schX={3} />
    </board>,
  )

  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()

  const kicadSnapshot = await takeKicadSnapshot({
    kicadFileContent: converter.getOutputString(),
    kicadFileType: "sch",
  })
  expect(kicadSnapshot.exitCode).toBe(0)

  // BUG: both titles fit inside their frames in tscircuit (top), but in KiCad
  // (bottom) the first one runs into the second.
  expect(
    stackCircuitJsonKicadPngs(
      await takeCircuitJsonSnapshot({
        circuitJson,
        outputType: "schematic",
      }),
      kicadSnapshot.generatedFileContent["temp_file.png"]!,
    ),
  ).toMatchPngSnapshot(import.meta.path)
}, 10_000)
