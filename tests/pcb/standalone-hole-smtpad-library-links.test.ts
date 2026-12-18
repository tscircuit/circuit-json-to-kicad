import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { KicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"

test("standalone square/rect holes and pill/rotated_pill/rounded smt pads use distinct library links", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board1",
      center: { x: 0, y: 0 },
      width: 40,
      height: 40,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "pcb_hole",
      pcb_hole_id: "hole_sq",
      hole_shape: "square",
      hole_diameter: 2.5,
      x: -10,
      y: 0,
    },
    {
      type: "pcb_hole",
      pcb_hole_id: "hole_rect",
      hole_shape: "rect",
      hole_width: 3,
      hole_height: 1.5,
      x: -5,
      y: 0,
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad_pill",
      shape: "pill",
      x: 5,
      y: 0,
      width: 2.4,
      height: 1.2,
      radius: 0.6,
      layer: "top",
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad_rot_pill",
      shape: "rotated_pill",
      x: 10,
      y: 0,
      width: 2.4,
      height: 1.2,
      radius: 0.6,
      ccw_rotation: 45,
      layer: "top",
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pad_rot_rect",
      shape: "rotated_rect",
      x: 15,
      y: 0,
      width: 2,
      height: 1,
      ccw_rotation: 30,
      corner_radius: 0.2,
      layer: "top",
    },
  ]

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const kicadPcb = KicadPcb.parse(converter.getOutputString())[0] as KicadPcb

  const links = kicadPcb.footprints.map((fp) => fp.libraryLink)
  expect(links).toContain("tscircuit:hole_square_holeDiameter2.5mm")
  expect(links).toContain("tscircuit:hole_rect_holeWidth3mm_holeHeight1.5mm")
  expect(links).toContain(
    "tscircuit:smtpad_pill_width2.4mm_height1.2mm_radius0.6mm",
  )
  expect(links).toContain(
    "tscircuit:smtpad_rotated_pill_width2.4mm_height1.2mm_radius0.6mm_ccwRotation45deg",
  )
  expect(links).toContain(
    "tscircuit:smtpad_rotated_rect_width2mm_height1mm_ccwRotation30deg_cornerRadius0.2mm",
  )
})
