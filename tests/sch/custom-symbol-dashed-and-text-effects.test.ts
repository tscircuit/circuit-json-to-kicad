import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { parseKicadSch } from "kicadts"
import { CircuitJsonToKicadSchConverter } from "lib/schematic/CircuitJsonToKicadSchConverter"

test("custom symbol preserves dashed strokes on circles, lines, paths and text anchor/rotation/color", () => {
  const circuitJson = [
    {
      type: "source_component",
      source_component_id: "sc_1",
      name: "U1",
      ftype: "simple_chip",
    },
    {
      type: "schematic_symbol",
      schematic_symbol_id: "sym_1",
      center: { x: 0, y: 0 },
      size: { width: 2, height: 2 },
    },
    {
      type: "schematic_component",
      schematic_component_id: "comp_1",
      source_component_id: "sc_1",
      schematic_symbol_id: "sym_1",
      center: { x: 0, y: 0 },
      size: { width: 2, height: 2 },
      is_box_with_pins: false,
    },
    {
      type: "schematic_circle",
      schematic_circle_id: "circ_1",
      schematic_symbol_id: "sym_1",
      center: { x: 0, y: 0 },
      radius: 0.5,
      stroke_width: 0.05,
      is_filled: false,
      is_dashed: true,
    },
    {
      type: "schematic_line",
      schematic_line_id: "line_1",
      schematic_symbol_id: "sym_1",
      x1: -1,
      y1: 0,
      x2: 1,
      y2: 0,
      stroke_width: 0.05,
      is_dashed: true,
    },
    {
      type: "schematic_path",
      schematic_path_id: "path_1",
      schematic_symbol_id: "sym_1",
      points: [
        { x: -1, y: -1 },
        { x: 0, y: 1 },
        { x: 1, y: -1 },
      ],
      stroke_width: 0.05,
      is_filled: false,
      is_dashed: true,
    },
    {
      type: "schematic_text",
      schematic_text_id: "text_1",
      schematic_symbol_id: "sym_1",
      text: "CLK",
      position: { x: 0.2, y: 0.3 },
      font_size: 0.2,
      anchor: "top_left",
      rotation: 90,
      color: "rgb(0, 128, 255)",
    },
  ] as unknown as CircuitJson

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()
  const sch = parseKicadSch(converter.getOutputString())

  const libSymbol = sch.libSymbols?.symbols[0]
  const drawingSub = libSymbol?.subSymbols.find((s) =>
    s.libraryId?.endsWith("_0_1"),
  )
  expect(drawingSub).toBeDefined()

  expect(drawingSub!.circles).toHaveLength(1)
  expect(drawingSub!.circles[0]!.getString()).toContain("(type dash)")

  expect(drawingSub!.polylines).toHaveLength(2)
  for (const poly of drawingSub!.polylines) {
    expect(poly.getString()).toContain("(type dash)")
  }

  expect(drawingSub!.texts).toHaveLength(1)
  const symText = drawingSub!.texts[0]!
  expect(symText.at?.angle).toBe(90)
  expect(symText.effects?.justify?.horizontal).toBe("left")
  expect(symText.effects?.justify?.vertical).toBe("top")
  expect(symText.effects?.font?.color).toEqual({
    r: 0,
    g: 128,
    b: 255,
    a: 1,
  })
})
