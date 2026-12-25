import { expect, test } from "bun:test"
import { createThruHolePadFromCircuitJson } from "lib/pcb/stages/utils/CreateThruHolePadFromCircuitJson"

// Matches KiCad's RotatePoint (libs/kimath/src/trigo.cpp) in Y-down coordinates:
// x' = x*cos(a) + y*sin(a), y' = -x*sin(a) + y*cos(a)
function kicadRotatePoint(
  pt: { x: number; y: number },
  angleDeg: number,
): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return {
    x: pt.x * c + pt.y * s,
    y: -pt.x * s + pt.y * c,
  }
}

// Computes board-world KiCad drill position (PAD::GetPosition) and copper
// shape center (PAD::ShapePos) from footprint + pad S-expression fields.
function getKicadBoardPositions({
  footprintCenterKicad,
  footprintAngleDeg,
  padAt,
  drillOffset,
}: {
  footprintCenterKicad: { x: number; y: number }
  footprintAngleDeg: number
  padAt: { x: number; y: number; angle?: number }
  drillOffset?: { x: number; y: number }
}) {
  const rotatedLocal = kicadRotatePoint(
    { x: padAt.x, y: padAt.y },
    footprintAngleDeg,
  )
  const drillPos = {
    x: footprintCenterKicad.x + rotatedLocal.x,
    y: footprintCenterKicad.y + rotatedLocal.y,
  }
  const offset = drillOffset ?? { x: 0, y: 0 }
  const rotatedOffset = kicadRotatePoint(offset, padAt.angle ?? 0)
  const shapePos = {
    x: drillPos.x + rotatedOffset.x,
    y: drillPos.y + rotatedOffset.y,
  }
  return { drillPos, shapePos }
}

test("createThruHolePadFromCircuitJson anchors pad.at at drill center and preserves copper shape position", () => {
  const platedHole: any = {
    type: "pcb_plated_hole" as const,
    shape: "pill_hole_with_rect_pad" as const,
    hole_shape: "pill" as const,
    pad_shape: "rect" as const,
    hole_width: 0.6,
    hole_height: 1.2,
    rect_pad_width: 1.6,
    rect_pad_height: 2,
    hole_offset_x: 0.2,
    hole_offset_y: 0.1,
    x: 5,
    y: 5,
    layers: ["top", "bottom"],
    pcb_plated_hole_id: "pcb_plated_hole_test",
  }

  const pad = createThruHolePadFromCircuitJson({
    platedHole,
    componentCenter: { x: 5, y: 5 },
    padNumber: 1,
    componentRotation: 0,
  })

  expect(pad).not.toBeNull()
  expect(pad!.at!.x).toBeCloseTo(0.2, 6)
  expect(pad!.at!.y).toBeCloseTo(-0.1, 6)
  expect(pad!.drill!.offset!.x).toBeCloseTo(-0.2, 6)
  expect(pad!.drill!.offset!.y).toBeCloseTo(0.1, 6)

  const { drillPos, shapePos } = getKicadBoardPositions({
    footprintCenterKicad: { x: 5, y: -5 },
    footprintAngleDeg: 0,
    padAt: pad!.at!,
    drillOffset: pad!.drill!.offset,
  })
  expect(drillPos.x).toBeCloseTo(5.2, 6)
  expect(drillPos.y).toBeCloseTo(-5.1, 6)
  expect(shapePos.x).toBeCloseTo(5, 6)
  expect(shapePos.y).toBeCloseTo(-5, 6)
})

test("createThruHolePadFromCircuitJson handles component rotation and pad rotation for hole offsets", () => {
  const baseHole: any = {
    type: "pcb_plated_hole" as const,
    shape: "circular_hole_with_rect_pad" as const,
    hole_diameter: 0.5,
    rect_pad_width: 1.0,
    rect_pad_height: 0.6,
    hole_offset_x: 0.2,
    hole_offset_y: -0.1,
    x: 6,
    y: 4,
    layers: ["top", "bottom"],
    pcb_plated_hole_id: "pcb_plated_hole_rot",
  }

  for (const componentRotation of [0, 90, 180, 270, 45]) {
    for (const rectCcwRotation of [0, 90, 45, 135]) {
      const pad = createThruHolePadFromCircuitJson({
        platedHole: { ...baseHole, rect_ccw_rotation: rectCcwRotation },
        componentCenter: { x: 5, y: 5 },
        padNumber: 1,
        componentRotation,
      })

      expect(pad).not.toBeNull()
      const { drillPos, shapePos } = getKicadBoardPositions({
        footprintCenterKicad: { x: 5, y: -5 },
        footprintAngleDeg: componentRotation,
        padAt: pad!.at!,
        drillOffset: pad!.drill!.offset,
      })

      // Board-world KiCad drill position must be (x + hole_offset_x, -(y + hole_offset_y))
      expect(drillPos.x).toBeCloseTo(6.2, 5)
      expect(drillPos.y).toBeCloseTo(-3.9, 5)
      // Board-world KiCad copper pad center must stay at (x, -y)
      expect(shapePos.x).toBeCloseTo(6, 5)
      expect(shapePos.y).toBeCloseTo(-4, 5)
    }
  }
})
