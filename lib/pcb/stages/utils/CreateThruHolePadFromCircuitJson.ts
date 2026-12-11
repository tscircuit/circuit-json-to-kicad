import type { PcbPlatedHole } from "circuit-json"
import { FootprintPad, PadDrill, PadNet } from "kicadts"
import { applyToPoint, identity, rotate } from "transformation-matrix"
import type { PcbNetInfo } from "../../../types"
import { generateDeterministicUuid } from "./generateDeterministicUuid"

export function createThruHolePadFromCircuitJson({
  platedHole,
  componentCenter,
  padNumber,
  componentRotation = 0,
  netInfo,
  componentId,
}: {
  platedHole: PcbPlatedHole
  componentCenter: { x: number; y: number }
  padNumber: number | string
  componentRotation?: number
  netInfo?: PcbNetInfo
  componentId?: string
}): FootprintPad | null {
  if (!("x" in platedHole && "y" in platedHole)) {
    return null
  }

  const holeOffsetX =
    "hole_offset_x" in platedHole ? (platedHole.hole_offset_x ?? 0) : 0
  const holeOffsetY =
    "hole_offset_y" in platedHole ? (platedHole.hole_offset_y ?? 0) : 0

  // KiCad anchors `(pad ... (at x y angle))` at the drill center and shifts the
  // copper shape via `ShapePos = GetPosition() + RotatePoint(offset, angle)`.
  // Circuit JSON anchors `(x, y)` at the copper pad center with `(hole_offset_x,
  // hole_offset_y)` locating the drill in Y-up board coordinates.
  const relativeX = platedHole.x + holeOffsetX - componentCenter.x
  const relativeY = -(platedHole.y + holeOffsetY - componentCenter.y)

  // Apply component rotation to drill position using transformation matrix
  const rotationMatrix =
    componentRotation !== 0
      ? rotate((componentRotation * Math.PI) / 180)
      : identity()

  const rotatedPos = applyToPoint(rotationMatrix, {
    x: relativeX,
    y: relativeY,
  })

  // Determine pad shape and absolute board orientation before computing the
  // drill offset, since KiCad rotates drill.offset by the pad's orientation.
  let padShape: "circle" | "oval" | "rect" = "circle"
  let padSize: [number, number]
  let rotation = 0

  if (platedHole.shape === "circle") {
    padShape = "circle"
    padSize = [platedHole.outer_diameter, platedHole.outer_diameter]
  } else if (platedHole.shape === "pill" || platedHole.shape === "oval") {
    padShape = "oval"
    rotation = platedHole.ccw_rotation || 0
    padSize = [platedHole.outer_width, platedHole.outer_height]
  } else if (platedHole.shape === "pill_hole_with_rect_pad") {
    padShape = "rect"
    padSize = [platedHole.rect_pad_width, platedHole.rect_pad_height]
  } else if (platedHole.shape === "circular_hole_with_rect_pad") {
    padShape = "rect"
    padSize = [platedHole.rect_pad_width, platedHole.rect_pad_height]
    rotation = platedHole.rect_ccw_rotation || 0
  } else if (platedHole.shape === "rotated_pill_hole_with_rect_pad") {
    padShape = "rect"
    padSize = [platedHole.rect_pad_width, platedHole.rect_pad_height]
    rotation = platedHole.rect_ccw_rotation || 0
  } else {
    padShape = "circle"
    padSize = [1.6, 1.6]
  }

  let drillOffset: { x: number; y: number } | undefined
  if (holeOffsetX !== 0 || holeOffsetY !== 0) {
    // Board-frame vector from drill center to copper center in KiCad Y-down is
    // (-holeOffsetX, holeOffsetY). Apply +rotation so KiCad's RotatePoint yields
    // (-holeOffsetX, holeOffsetY) in board space.
    const padRotationMatrix =
      rotation !== 0 ? rotate((rotation * Math.PI) / 180) : identity()
    drillOffset = applyToPoint(padRotationMatrix, {
      x: -holeOffsetX,
      y: holeOffsetY,
    })
  }

  let drill: PadDrill
  if (platedHole.shape === "circle") {
    drill = new PadDrill({
      diameter: platedHole.hole_diameter,
      offset: drillOffset,
    })
  } else if (
    platedHole.shape === "pill" ||
    platedHole.shape === "oval" ||
    platedHole.shape === "pill_hole_with_rect_pad" ||
    platedHole.shape === "rotated_pill_hole_with_rect_pad"
  ) {
    drill = new PadDrill({
      oval: true,
      diameter: platedHole.hole_width,
      width: platedHole.hole_height,
      offset: drillOffset,
    })
  } else if (platedHole.shape === "circular_hole_with_rect_pad") {
    drill = new PadDrill({
      diameter: platedHole.hole_diameter,
      offset: drillOffset,
    })
  } else {
    drill = new PadDrill({ diameter: 0.8, offset: drillOffset })
  }

  // Generate deterministic UUID for pad
  const padData = `thruhole:${componentId}:${padNumber}:${rotatedPos.x},${rotatedPos.y}`
  const pad = new FootprintPad({
    number: String(padNumber),
    padType: "thru_hole",
    shape: padShape,
    at: [rotatedPos.x, rotatedPos.y, rotation],
    size: padSize,
    drill: drill,
    layers: ["*.Cu", "*.Mask"],
    removeUnusedLayers: false,
    uuid: generateDeterministicUuid(padData),
  })

  if (netInfo) {
    pad.net = new PadNet(netInfo.id, netInfo.name)
  }

  return pad
}
