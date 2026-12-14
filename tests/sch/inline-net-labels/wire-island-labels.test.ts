import { expect, test } from "bun:test"
import { parseKicadSch } from "kicadts"
import { CircuitJsonToKicadSchConverter } from "lib"
import { exportNativeSchematicNets } from "../../fixtures/export-native-schematic-nets"

test.each([
  "repro21-generated-system-automotive-mirror",
  "repro22-generated-system-light-motor-control",
])("%s keeps one CAN label per continuous wire island", async (fixture) => {
  const circuitJson = await Bun.file(
    new URL(`../../assets/${fixture}.circuit.json`, import.meta.url),
  ).json()
  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()
  const sheet = converter
    .getOutputFiles({ schematicFilename: "root.kicad_sch" })
    .find((file) => file.filename === "communication_interface.kicad_sch")!
  expect(sheet).toBeDefined()
  const schematic = parseKicadSch(sheet.content)
  for (const name of ["CANH", "CANL"]) {
    expect(
      schematic.labels.filter((label) => label.value === name),
    ).toHaveLength(1)
  }
  const nets = await exportNativeSchematicNets(circuitJson)
  expect(nets).toContainEqual({
    name: "/TCAN1042 CAN Interface/CANH",
    pins: ["C26.1", "L7.3", "R23.1", "U7.2"],
  })
  expect(nets).toContainEqual({
    name: "/TCAN1042 CAN Interface/CANL",
    pins: ["C30.1", "L7.2", "R24.2", "U7.1"],
  })
})
