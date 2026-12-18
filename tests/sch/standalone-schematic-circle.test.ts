import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { parseKicadSch } from "kicadts"
import { CircuitJsonToKicadSchConverter } from "lib"

test("standalone schematic_circle exports as two semicircular KiCad schematic arcs with styles", () => {
  const circuitJson: CircuitJson = [
    {
      type: "schematic_circle",
      schematic_circle_id: "circle_1",
      center: { x: 2, y: 3 },
      radius: 1,
      stroke_width: 0.1,
      color: "#ff0000",
      is_filled: true,
      fill_color: "#112233",
      is_dashed: true,
    },
    {
      type: "schematic_circle",
      schematic_circle_id: "circle_component_owned",
      schematic_component_id: "comp_1",
      center: { x: 10, y: 10 },
      radius: 2,
      stroke_width: 0.1,
      color: "#000000",
      is_filled: false,
      is_dashed: false,
    },
    {
      type: "schematic_circle",
      schematic_circle_id: "circle_zero_radius",
      center: { x: 0, y: 0 },
      radius: 0,
      stroke_width: 0.1,
      color: "#000000",
      is_filled: false,
      is_dashed: false,
    },
  ]

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()

  const parsed = parseKicadSch(converter.getOutputString())
  expect(parsed.arcs).toHaveLength(2)

  const [upper, lower] = parsed.arcs
  expect(upper?.stroke?.type).toBe("dash")
  expect(upper?.stroke?.width).toBeGreaterThan(0)
  expect(upper?.stroke?.color).toMatchObject({ r: 255, g: 0, b: 0, a: 1 })
  expect(upper?.fill?.type).toBe("color")
  expect(upper?.fill?.color).toMatchObject({ r: 17, g: 34, b: 51, a: 1 })

  // Two semicircles share opposite endpoints and span equal radius in X and Y
  expect(upper!.start!.x).toBeCloseTo(lower!.end!.x, 5)
  expect(upper!.start!.y).toBeCloseTo(lower!.end!.y, 5)
  expect(upper!.end!.x).toBeCloseTo(lower!.start!.x, 5)
  expect(upper!.end!.y).toBeCloseTo(lower!.start!.y, 5)

  const diameterX = Math.abs(upper!.start!.x - upper!.end!.x)
  const diameterY = Math.abs(upper!.mid!.y - lower!.mid!.y)
  expect(diameterX).toBeGreaterThan(0)
  expect(diameterX).toBeCloseTo(diameterY, 5)
})

test("unfilled standalone schematic_circle defaults fill type to none", () => {
  const circuitJson: CircuitJson = [
    {
      type: "schematic_circle",
      schematic_circle_id: "circle_unfilled",
      center: { x: 0, y: 0 },
      radius: 1.5,
      stroke_width: 0.05,
      color: "#000000",
      is_filled: false,
      is_dashed: false,
    },
  ]

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()

  const parsed = parseKicadSch(converter.getOutputString())
  expect(parsed.arcs).toHaveLength(2)
  expect(parsed.arcs.every((arc) => arc.fill?.type === "none")).toBe(true)
  expect(parsed.arcs.every((arc) => arc.stroke?.type === "default")).toBe(true)
})
