import { expect, test } from "bun:test"
import { parseKicadSch } from "kicadts"
import { CircuitJsonToKicadSchConverter } from "lib"
import { Circuit } from "tscircuit"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"
import { takeCircuitJsonSnapshot } from "../../fixtures/take-circuit-json-snapshot"
import { takeKicadSnapshot } from "../../fixtures/take-kicad-snapshot"

test("repro33: standalone schematic rect and text styles are preserved on export", async () => {
  const circuit = new Circuit()

  circuit.add(
    <board width="10mm" height="10mm" routingDisabled>
      <resistor name="R1" resistance="1k" footprint="0402" schX={0} schY={0} />
      <schematicrect schX={0} schY={0} width={4} height={3} isDashed />
      <schematictext
        text="Left-anchored note"
        schX={-2}
        schY={2}
        anchor="left"
        fontSize={0.5}
      />
    </board>,
  )

  await circuit.renderUntilSettled()

  const circuitJson = circuit.getCircuitJson()
  expect(
    circuitJson.filter((element) => element.type === "schematic_rect"),
  ).toMatchObject([{ width: 4, height: 3, is_dashed: true }])
  expect(
    circuitJson.filter((element) => element.type === "schematic_text"),
  ).toMatchObject([
    { text: "Left-anchored note", anchor: "left", font_size: 0.5 },
  ])

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()

  const output = converter.getOutputString()
  const parsedSchematic = parseKicadSch(output)
  expect(
    parsedSchematic.rectangles.map((rectangle) => rectangle.stroke?.type),
  ).toEqual(["dash"])
  expect(
    parsedSchematic.texts.map((text) => ({
      value: text.value,
      size: text.effects?.font.size,
      justify: text.effects?.justify?.horizontal,
    })),
  ).toEqual([
    {
      value: "Left-anchored note",
      size: { height: 5.625, width: 4.5 },
      justify: "left",
    },
  ])

  const kicadSnapshot = await takeKicadSnapshot({
    kicadFileContent: output,
    kicadFileType: "sch",
  })
  expect(kicadSnapshot.exitCode).toBe(0)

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
