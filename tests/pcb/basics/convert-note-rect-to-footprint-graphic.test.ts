import { expect, test } from "bun:test"
import { FpPoly, FpRect } from "kicadts"
import { convertNoteRectToFootprintGraphic } from "lib/pcb/stages/footprints-stage-converters/convert-note-rect-to-footprint-graphic"

test("convertNoteRectToFootprintGraphic preserves rounded corners, fill, dashed stroke, and stroke suppression", () => {
  const roundedDashed = convertNoteRectToFootprintGraphic({
    rect: {
      type: "pcb_fabrication_note_rect",
      pcb_fabrication_note_rect_id: "fab_rect_rounded",
      pcb_component_id: "pcb_component_0",
      layer: "top",
      center: { x: 0, y: 0 },
      width: 4,
      height: 2,
      stroke_width: 0.12,
      corner_radius: 0.5,
      is_filled: true,
      has_stroke: true,
      is_stroke_dashed: true,
    },
    layer: "F.Fab",
    footprintOrigin: { x: 0, y: 0 },
    ccwRotationDegrees: 0,
  })

  expect(roundedDashed).toBeInstanceOf(FpPoly)
  const serializedRounded = roundedDashed.getString()
  expect(serializedRounded).toContain("(type dash)")
  expect(serializedRounded).toContain("(width 0.12)")
  expect(serializedRounded).toContain("(fill yes)")
  expect((roundedDashed as FpPoly).points?.points.length).toBeGreaterThan(4)

  const fillOnlySharp = convertNoteRectToFootprintGraphic({
    rect: {
      type: "pcb_note_rect",
      pcb_note_rect_id: "note_rect_fill_only",
      pcb_component_id: "pcb_component_0",
      layer: "top",
      center: { x: 1, y: 1 },
      width: 2,
      height: 1,
      stroke_width: 0.15,
      is_filled: true,
      has_stroke: false,
      is_stroke_dashed: false,
    },
    layer: "F.Fab",
    footprintOrigin: { x: 0, y: 0 },
    ccwRotationDegrees: 0,
  })

  expect(fillOnlySharp).toBeInstanceOf(FpRect)
  const serializedSharp = fillOnlySharp.getString()
  expect(serializedSharp).toContain("(type solid)")
  expect(serializedSharp).toContain("(width 0)")
  expect(serializedSharp).toContain("(fill yes)")
})
