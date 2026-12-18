import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { parseKicadSch, Xy } from "kicadts"
import { CircuitJsonToKicadSchConverter } from "lib"

test("rotated standalone schematic_rect exports as a closed rotated polyline while unrotated stays a rectangle", () => {
  const circuitJson: CircuitJson = [
    {
      type: "schematic_rect",
      schematic_rect_id: "rect_rotated",
      center: { x: 0, y: 0 },
      width: 4,
      height: 2,
      rotation: 45,
      stroke_width: 0.1,
      color: "#0000ff",
      is_filled: true,
      fill_color: "#123456",
      is_dashed: true,
    },
    {
      type: "schematic_rect",
      schematic_rect_id: "rect_axis_aligned",
      center: { x: 6, y: 0 },
      width: 2,
      height: 2,
      rotation: 0,
      stroke_width: 0.1,
      color: "#000000",
      is_filled: false,
      is_dashed: false,
    },
  ]

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()

  const output = converter.getOutputString()
  const parsed = parseKicadSch(output)

  // Unrotated rect stays a native SchematicRectangle
  expect(parsed.rectangles).toHaveLength(1)

  // Rotated rect becomes a closed 5-point rotated Polyline
  expect(parsed.polylines).toHaveLength(1)
  const poly = parsed.polylines[0]!
  expect(poly.stroke?.type).toBe("dash")
  expect(poly.stroke?.color).toMatchObject({ r: 0, g: 0, b: 255, a: 1 })

  const pts = poly.points!.points.filter((p): p is Xy => p instanceof Xy)
  expect(pts).toHaveLength(5)
  expect(pts[0]!.x).toBeCloseTo(pts[4]!.x, 5)
  expect(pts[0]!.y).toBeCloseTo(pts[4]!.y, 5)

  // Non-axis-aligned: corners should not form only 2 distinct X or Y coordinates
  const uniqueXs = new Set(pts.slice(0, 4).map((p) => p.x.toFixed(3)))
  const uniqueYs = new Set(pts.slice(0, 4).map((p) => p.y.toFixed(3)))
  expect(uniqueXs.size).toBe(4)
  expect(uniqueYs.size).toBe(4)
})

test("standalone schematic_text converts clockwise Circuit JSON rotation to KiCad angle convention", () => {
  const circuitJson: CircuitJson = [
    {
      type: "schematic_text",
      schematic_text_id: "txt_0",
      text: "R0",
      position: { x: 0, y: 0 },
      rotation: 0,
      font_size: 1,
      anchor: "center",
      color: "#000000",
    },
    {
      type: "schematic_text",
      schematic_text_id: "txt_90",
      text: "R90",
      position: { x: 2, y: 0 },
      rotation: 90,
      font_size: 1,
      anchor: "center",
      color: "#000000",
    },
    {
      type: "schematic_text",
      schematic_text_id: "txt_270",
      text: "R270",
      position: { x: 4, y: 0 },
      rotation: 270,
      font_size: 1,
      anchor: "center",
      color: "#000000",
    },
    {
      type: "schematic_text",
      schematic_text_id: "txt_neg90",
      text: "RNEG90",
      position: { x: 6, y: 0 },
      rotation: -90,
      font_size: 1,
      anchor: "center",
      color: "#000000",
    },
  ]

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()

  const parsed = parseKicadSch(converter.getOutputString())
  const anglesByValue = Object.fromEntries(
    parsed.texts.map((t) => [t.value, t.at?.angle ?? 0]),
  )

  expect(anglesByValue).toEqual({
    R0: 0,
    R90: 270,
    R270: 90,
    RNEG90: 90,
  })
})
