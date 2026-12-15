import type { PcbPlatedHole } from "circuit-json"
import {
  FootprintPad,
  PadDrill,
  PadNet,
  PadOptions,
  type PadPrimitives,
} from "kicadts"
import { applyToPoint, identity, rotate } from "transformation-matrix"
import type { PcbNetInfo } from "../../../types"
import { createFilledPolygonPrimitives } from "./custom-pad-geometry"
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

  const relativeX = platedHole.x - componentCenter.x
  const relativeY = -(platedHole.y - componentCenter.y)

  const rotationMatrix =
    componentRotation !== 0
      ? rotate((componentRotation * Math.PI) / 180)
      : identity()

  const rotatedPos = applyToPoint(rotationMatrix, {
    x: relativeX,
    y: relativeY,
  })

  let padShape: "circle" | "oval" | "rect" | "roundrect" | "custom" = "circle"
  let padSize: [number, number]
  let drill: PadDrill
  let rotation = 0
  let roundrectRatio: number | undefined
  let padOptions: PadOptions | undefined
  let padPrimitives: PadPrimitives | undefined

  const hasHoleOffset =
    "hole_offset_x" in platedHole || "hole_offset_y" in platedHole

  let drillOffset: { x: number; y: number } | undefined

  if (hasHoleOffset) {
    const rawOffset = {
      x: platedHole.hole_offset_x ?? 0,
      y: platedHole.hole_offset_y ?? 0,
    }

    if (rawOffset.x !== 0 || rawOffset.y !== 0) {
      const rotatedOffset = applyToPoint(rotationMatrix, {
        x: -rawOffset.x,
        y: rawOffset.y,
      })

      drillOffset = rotatedOffset
    }
  }

  if (platedHole.shape === "circle") {
    padShape = "circle"
    padSize = [platedHole.outer_diameter, platedHole.outer_diameter]
    drill = new PadDrill({
      diameter: platedHole.hole_diameter,
      offset: drillOffset,
    })
  } else if (platedHole.shape === "pill" || platedHole.shape === "oval") {
    padShape = "oval"
    rotation = platedHole.ccw_rotation || 0
    padSize = [platedHole.outer_width, platedHole.outer_height]
    drill = new PadDrill({
      oval: true,
      diameter: platedHole.hole_width,
      width: platedHole.hole_height,
      offset: drillOffset,
    })
  } else if (platedHole.shape === "pill_hole_with_rect_pad") {
    padSize = [platedHole.rect_pad_width, platedHole.rect_pad_height]
    const minSide = Math.min(
      platedHole.rect_pad_width,
      platedHole.rect_pad_height,
    )
    if (
      platedHole.rect_border_radius &&
      platedHole.rect_border_radius > 0 &&
      minSide > 0
    ) {
      padShape = "roundrect"
      roundrectRatio = Math.min(0.5, platedHole.rect_border_radius / minSide)
    } else {
      padShape = "rect"
    }
    drill = new PadDrill({
      oval: true,
      diameter: platedHole.hole_width,
      width: platedHole.hole_height,
      offset: drillOffset,
    })
  } else if (platedHole.shape === "circular_hole_with_rect_pad") {
    padSize = [platedHole.rect_pad_width, platedHole.rect_pad_height]
    const minSide = Math.min(
      platedHole.rect_pad_width,
      platedHole.rect_pad_height,
    )
    if (
      platedHole.rect_border_radius &&
      platedHole.rect_border_radius > 0 &&
      minSide > 0
    ) {
      padShape = "roundrect"
      roundrectRatio = Math.min(0.5, platedHole.rect_border_radius / minSide)
    } else {
      padShape = "rect"
    }
    drill = new PadDrill({
      diameter: platedHole.hole_diameter,
      offset: drillOffset,
    })
    rotation = platedHole.rect_ccw_rotation || 0
  } else if (platedHole.shape === "rotated_pill_hole_with_rect_pad") {
    padSize = [platedHole.rect_pad_width, platedHole.rect_pad_height]
    const minSide = Math.min(
      platedHole.rect_pad_width,
      platedHole.rect_pad_height,
    )
    if (
      platedHole.rect_border_radius &&
      platedHole.rect_border_radius > 0 &&
      minSide > 0
    ) {
      padShape = "roundrect"
      roundrectRatio = Math.min(0.5, platedHole.rect_border_radius / minSide)
    } else {
      padShape = "rect"
    }
    drill = new PadDrill({
      oval: true,
      diameter: platedHole.hole_width,
      width: platedHole.hole_height,
      offset: drillOffset,
    })
    rotation = platedHole.rect_ccw_rotation || 0
  } else if (
    platedHole.shape === "hole_with_polygon_pad" &&
    platedHole.pad_outline &&
    platedHole.pad_outline.length >= 3
  ) {
    padShape = "custom"
    padSize = [0.001, 0.001]
    rotation = platedHole.ccw_rotation || 0
    padOptions = new PadOptions()
    padOptions.anchor = "circle"
    padPrimitives = createFilledPolygonPrimitives({
      contours: [platedHole.pad_outline],
      center: { x: 0, y: 0 },
    })
    if (
      platedHole.hole_shape === "oval" ||
      platedHole.hole_shape === "pill" ||
      platedHole.hole_shape === "rotated_pill"
    ) {
      drill = new PadDrill({
        oval: true,
        diameter: platedHole.hole_width ?? 0.8,
        width: platedHole.hole_height ?? 0.8,
        offset: drillOffset,
      })
    } else {
      drill = new PadDrill({
        diameter: platedHole.hole_diameter ?? 0.8,
        offset: drillOffset,
      })
    }
  } else {
    padShape = "circle"
    padSize = [1.6, 1.6]
    drill = new PadDrill({ diameter: 0.8, offset: drillOffset })
  }

  const padData = `thruhole:${componentId}:${padNumber}:${rotatedPos.x},${rotatedPos.y}`
  const pad = new FootprintPad({
    number: String(padNumber),
    padType: "thru_hole",
    shape: padShape,
    at: [rotatedPos.x, rotatedPos.y, rotation],
    size: padSize,
    drill,
    layers: platedHole.is_covered_with_solder_mask
      ? ["*.Cu"]
      : ["*.Cu", "*.Mask"],
    solderMaskMargin: platedHole.soldermask_margin,
    roundrectRatio,
    removeUnusedLayers: false,
    uuid: generateDeterministicUuid(padData),
  })

  if (padOptions) {
    pad.options = padOptions
  }
  if (padPrimitives) {
    pad.primitives = padPrimitives
  }

  if (netInfo) {
    pad.net = new PadNet(netInfo.id, netInfo.name)
  }

  return pad
}
