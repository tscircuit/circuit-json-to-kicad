import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"
import { convertSilkscreenCircles } from "lib/pcb/stages/footprints-stage-converters/convertSilkscreenCircles"

test("silkscreen circle centers account for component rotation", () => {
  const [circle] = convertSilkscreenCircles(
    [
      {
        type: "pcb_silkscreen_circle",
        pcb_silkscreen_circle_id: "pcb_silkscreen_circle_test",
        pcb_component_id: "pcb_component_test",
        center: { x: 11, y: 20 },
        radius: 0.5,
        layer: "top",
        stroke_width: 0.1,
      },
    ],
    {
      componentCenter: { x: 10, y: 20 },
      componentRotation: 90,
    },
  )

  expect(circle).toBeDefined()
  expect(circle!.center).toBeDefined()
  expect(circle!.end).toBeDefined()
  expect(circle!.center!.x).toBeCloseTo(0, 6)
  expect(circle!.center!.y).toBeCloseTo(1, 6)
  expect(circle!.end!.x).toBeCloseTo(0.5, 6)
  expect(circle!.end!.y).toBeCloseTo(1, 6)
  expect(circle!.fill).toBe(false)
})

test("silkscreen circles preserve is_filled and explicit zero stroke_width in KiCad output", () => {
  const circuitJson: CircuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "board_0",
      center: { x: 0, y: 0 },
      width: 20,
      height: 20,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "source_component",
      source_component_id: "sc_0",
      name: "U1",
      ftype: "simple_chip",
    },
    {
      type: "pcb_component",
      pcb_component_id: "pc_0",
      source_component_id: "sc_0",
      center: { x: 0, y: 0 },
      width: 4,
      height: 4,
      layer: "top",
      rotation: 0,
      obstructs_within_bounds: false,
    },
    {
      type: "pcb_silkscreen_circle",
      pcb_silkscreen_circle_id: "filled_dot",
      pcb_component_id: "pc_0",
      center: { x: -1.5, y: 1.5 },
      radius: 0.25,
      layer: "top",
      stroke_width: 0,
      is_filled: true,
    },
    {
      type: "pcb_silkscreen_circle",
      pcb_silkscreen_circle_id: "unfilled_ring",
      pcb_component_id: "pc_0",
      center: { x: 1.5, y: -1.5 },
      radius: 0.4,
      layer: "bottom",
      stroke_width: 0.12,
      is_filled: false,
    },
  ]

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const kicadPcb = parseKicadPcb(converter.getOutputString())

  expect(kicadPcb.footprints).toHaveLength(1)
  const circles = kicadPcb.footprints[0]!.fpCircles
  expect(circles).toHaveLength(2)

  const filled = circles[0]!
  expect(filled.fill).toBe(true)
  expect(filled.stroke?.width).toBe(0)
  expect(filled.layer?.names).toEqual(["F.SilkS"])
  expect(filled.getString()).toContain("(fill yes)")

  const unfilled = circles[1]!
  expect(unfilled.fill).toBe(false)
  expect(unfilled.stroke?.width).toBe(0.12)
  expect(unfilled.layer?.names).toEqual(["B.SilkS"])
  expect(unfilled.getString()).toContain("(fill no)")
})
