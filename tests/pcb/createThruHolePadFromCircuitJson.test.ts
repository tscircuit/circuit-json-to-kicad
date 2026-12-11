import { expect, test } from "bun:test"
import { parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib"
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

test("issue #30: castellated plated holes with hole_offset place drills on board edge and copper flush inside", () => {
  const holes = [
    {
      id: "left",
      x: -3.75,
      y: 2.5,
      ox: -0.25,
      oy: 0,
      drillX: -4,
      drillY: -2.5,
    },
    { id: "top", x: -2.5, y: 3.75, ox: 0, oy: 0.25, drillX: -2.5, drillY: -4 },
    { id: "right", x: 3.75, y: 2.5, ox: 0.25, oy: 0, drillX: 4, drillY: -2.5 },
    {
      id: "bottom",
      x: -2.5,
      y: -3.75,
      ox: 0,
      oy: -0.25,
      drillX: -2.5,
      drillY: 4,
    },
  ]

  const circuitJson: any[] = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 8,
      height: 8,
      thickness: 1.4,
      num_layers: 2,
    },
    {
      type: "source_component",
      source_component_id: "source_component_0",
      name: "U1",
      ftype: "simple_chip",
    },
    {
      type: "pcb_component",
      pcb_component_id: "pcb_component_0",
      source_component_id: "source_component_0",
      center: { x: 0, y: 0 },
      width: 8,
      height: 8,
      layer: "top",
      rotation: 0,
    },
    ...holes.map((h, i) => ({
      type: "pcb_plated_hole",
      pcb_plated_hole_id: `ph_${h.id}`,
      pcb_component_id: "pcb_component_0",
      shape: "circular_hole_with_rect_pad",
      hole_diameter: 0.5,
      rect_pad_width: 0.5,
      rect_pad_height: 0.5,
      x: h.x,
      y: h.y,
      hole_offset_x: h.ox,
      hole_offset_y: h.oy,
      port_hints: [`pin${i + 1}`],
      layers: ["top", "bottom"],
    })),
  ]

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const pcb = parseKicadPcb(converter.getOutputString())
  const fp = pcb.footprints[0]!
  expect(fp.fpPads.length).toBe(4)

  const fpCenter = { x: fp.position!.x, y: fp.position!.y }
  const fpAngle = "angle" in fp.position! ? (fp.position.angle ?? 0) : 0

  for (let i = 0; i < holes.length; i++) {
    const h = holes[i]!
    const pad = fp.fpPads[i]!
    const { drillPos, shapePos } = getKicadBoardPositions({
      footprintCenterKicad: fpCenter,
      footprintAngleDeg: fpAngle,
      padAt: pad.at!,
      drillOffset: pad.drill?.offset,
    })
    expect(drillPos.x).toBeCloseTo(fpCenter.x + h.drillX, 5)
    expect(drillPos.y).toBeCloseTo(fpCenter.y + h.drillY, 5)
    expect(shapePos.x).toBeCloseTo(fpCenter.x + h.x, 5)
    expect(shapePos.y).toBeCloseTo(fpCenter.y - h.y, 5)
  }
})

test("issue #30: standalone pcb_plated_hole with hole_offset positions drill and copper accurately", () => {
  const circuitJson: any[] = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 10,
      height: 10,
      thickness: 1.6,
      num_layers: 2,
    },
    {
      type: "pcb_plated_hole",
      pcb_plated_hole_id: "standalone_ph_0",
      shape: "circular_hole_with_rect_pad",
      hole_diameter: 0.6,
      rect_pad_width: 1.6,
      rect_pad_height: 1.2,
      x: 2,
      y: 3,
      hole_offset_x: -0.3,
      hole_offset_y: 0.2,
      layers: ["top", "bottom"],
    },
  ]

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const pcb = parseKicadPcb(converter.getOutputString())
  const fp = pcb.footprints[0]!
  const pad = fp.fpPads[0]!
  const fpCenter = { x: fp.position!.x, y: fp.position!.y }
  const fpAngle = "angle" in fp.position! ? (fp.position.angle ?? 0) : 0
  const { drillPos, shapePos } = getKicadBoardPositions({
    footprintCenterKicad: fpCenter,
    footprintAngleDeg: fpAngle,
    padAt: pad.at!,
    drillOffset: pad.drill?.offset,
  })
  // Board center (0, 0) maps to KiCad (100, 100); pad copper stays at (102, 97)
  // while drill shifts by (-0.3, -0.2) in KiCad Y-down to (101.7, 96.8).
  expect(shapePos.x).toBeCloseTo(102, 5)
  expect(shapePos.y).toBeCloseTo(97, 5)
  expect(drillPos.x).toBeCloseTo(101.7, 5)
  expect(drillPos.y).toBeCloseTo(96.8, 5)
})
