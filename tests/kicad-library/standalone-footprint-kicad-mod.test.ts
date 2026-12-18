import { expect, test } from "bun:test"
import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson } from "circuit-json"
import { KicadFootprintToCircuitJsonConverter } from "kicad-to-circuit-json"
import { parseKicadMod } from "kicadts"
import { CircuitJsonToKicadModConverter } from "lib/footprint/CircuitJsonToKicadModConverter"

function createStandaloneFootprintCircuitJson(): CircuitJson {
  return [
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pcb_smtpad_1",
      shape: "rect",
      x: -2.7,
      y: 0.635,
      width: 1.5,
      height: 0.6,
      layer: "top",
      port_hints: ["1"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pcb_smtpad_2",
      shape: "rect",
      x: -2.7,
      y: -0.635,
      width: 1.5,
      height: 0.6,
      layer: "top",
      port_hints: ["2"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pcb_smtpad_3",
      shape: "rect",
      x: 2.7,
      y: -0.635,
      width: 1.5,
      height: 0.6,
      layer: "top",
      port_hints: ["3"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pcb_smtpad_4",
      shape: "rect",
      x: 2.7,
      y: 0.635,
      width: 1.5,
      height: 0.6,
      layer: "top",
      port_hints: ["4"],
    },
    {
      type: "pcb_silkscreen_path",
      pcb_silkscreen_path_id: "silk_path_1",
      layer: "top",
      stroke_width: 0.12,
      route: [
        { x: -1.5, y: 1.5 },
        { x: 1.5, y: 1.5 },
        { x: 1.5, y: -1.5 },
        { x: -1.5, y: -1.5 },
        { x: -1.5, y: 1.5 },
      ],
    },
    {
      type: "pcb_silkscreen_text",
      pcb_silkscreen_text_id: "silk_ref_placeholder",
      text: "{REF}",
      layer: "top",
      anchor_position: { x: 0, y: 2.4 },
      anchor_alignment: "center",
      font: "tscircuit2024",
      font_size: 1,
    },
    {
      type: "pcb_silkscreen_text",
      pcb_silkscreen_text_id: "silk_pin1_mark",
      text: "PIN1",
      layer: "top",
      anchor_position: { x: -2.7, y: 1.6 },
      anchor_alignment: "center",
      font: "tscircuit2024",
      font_size: 0.6,
    },
    {
      type: "pcb_courtyard_rect",
      pcb_courtyard_rect_id: "courtyard_1",
      layer: "top",
      center: { x: 0, y: 0 },
      width: 7.4,
      height: 3.8,
    },
  ] as CircuitJson
}

test("converts standalone footprint Circuit JSON without pcb_component or source_component to .kicad_mod", () => {
  const standaloneCircuitJson = createStandaloneFootprintCircuitJson()
  const converter = new CircuitJsonToKicadModConverter(standaloneCircuitJson, {
    footprintName: "MyLib:SOIC-4_Custom",
  })
  converter.runUntilFinished()

  const output = converter.getOutput()
  expect(output.footprintName).toBe("SOIC-4_Custom")

  const kicadModString = converter.getOutputString()
  const parsed = parseKicadMod(kicadModString)
  expect(parsed.libraryLink).toBe("SOIC-4_Custom")
  expect(kicadModString).toContain('(property "Reference" "REF**"')
  expect(kicadModString).toContain('"PIN1"')
  expect(kicadModString).not.toContain('"{REF}"')
  expect(kicadModString).toContain("(fp_line")

  const kicadToCircuitJson = new KicadFootprintToCircuitJsonConverter()
  kicadToCircuitJson.addFile("SOIC-4_Custom.kicad_mod", kicadModString)
  kicadToCircuitJson.runUntilFinished()
  const roundTripped = kicadToCircuitJson.getOutput() as CircuitJson
  expect(cju(roundTripped).pcb_smtpad.list()).toHaveLength(4)

  const defaultConverter = new CircuitJsonToKicadModConverter(
    standaloneCircuitJson,
  )
  defaultConverter.runUntilFinished()
  expect(defaultConverter.getOutputString()).toContain(
    '(property "Reference" "REF**"',
  )
})

test("renames single-component footprints with footprintName while rejecting unknown multi-component names and empty JSON", () => {
  const singleComponentCircuitJson: CircuitJson = [
    {
      type: "source_component",
      source_component_id: "source_component_1",
      name: "U1",
      ftype: "simple_chip",
    },
    {
      type: "pcb_component",
      pcb_component_id: "pcb_component_1",
      source_component_id: "source_component_1",
      center: { x: 0, y: 0 },
      width: 4,
      height: 4,
      layer: "top",
      rotation: 0,
      obstructs_within_bounds: false,
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pcb_smtpad_1",
      pcb_component_id: "pcb_component_1",
      shape: "rect",
      x: -1.5,
      y: 0,
      width: 1,
      height: 1.5,
      layer: "top",
      port_hints: ["1"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pcb_smtpad_2",
      pcb_component_id: "pcb_component_1",
      shape: "rect",
      x: 1.5,
      y: 0,
      width: 1,
      height: 1.5,
      layer: "top",
      port_hints: ["2"],
    },
  ]

  const converter = new CircuitJsonToKicadModConverter(
    singleComponentCircuitJson,
    { footprintName: "CustomDualPad" },
  )
  converter.runUntilFinished()
  const output = converter.getOutput()
  expect(output.footprintName).toBe("CustomDualPad")
  expect(parseKicadMod(output.kicadModString).libraryLink).toBe("CustomDualPad")

  const multiComponentCircuitJson: CircuitJson = [
    {
      type: "source_component",
      source_component_id: "src_1",
      name: "U1",
      ftype: "simple_chip",
    },
    {
      type: "pcb_component",
      pcb_component_id: "pcb_1",
      source_component_id: "src_1",
      center: { x: -5, y: 0 },
      width: 2,
      height: 2,
      layer: "top",
      rotation: 0,
      obstructs_within_bounds: false,
    },
    {
      type: "source_component",
      source_component_id: "src_2",
      name: "U2",
      ftype: "simple_chip",
    },
    {
      type: "pcb_component",
      pcb_component_id: "pcb_2",
      source_component_id: "src_2",
      center: { x: 5, y: 0 },
      width: 2,
      height: 2,
      layer: "top",
      rotation: 0,
      obstructs_within_bounds: false,
    },
  ]
  const multiConverter = new CircuitJsonToKicadModConverter(
    multiComponentCircuitJson,
    { footprintName: "DoesNotExist" },
  )
  multiConverter.runUntilFinished()
  expect(() => multiConverter.getOutput()).toThrow(
    'Footprint "DoesNotExist" not found',
  )

  const emptyConverter = new CircuitJsonToKicadModConverter([])
  emptyConverter.runUntilFinished()
  expect(() => emptyConverter.getOutput()).toThrow(
    "No footprints were generated",
  )
})
