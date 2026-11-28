import type { PcbFabricationNoteRect, PcbNoteRect } from "circuit-json"
import { FpPoly, FpRect, Stroke } from "kicadts"
import { applyToPoint, compose, translate } from "transformation-matrix"
import { generateDeterministicUuid } from "../utils/generateDeterministicUuid"
import { getRectanglePoints } from "../utils/getRectanglePoints"
import {
  type FootprintGraphicsPlacement,
  getBoardToFootprintTransform,
} from "./get-board-to-footprint-transform"

/**
 * Preserve rectangle corner points from board-world mm (+X right, +Y up)
 * in KiCad footprint-local mm (+X right, +Y down).
 */
export function convertNoteRectToFootprintGraphic({
  rect,
  layer,
  footprintOrigin,
  ccwRotationDegrees = 0,
}: FootprintGraphicsPlacement & {
  rect: PcbNoteRect | PcbFabricationNoteRect
  layer: string
}): FpRect | FpPoly {
  const rectToFootprintTransform = compose(
    getBoardToFootprintTransform({ footprintOrigin, ccwRotationDegrees }),
    translate(rect.center.x, rect.center.y),
  )
  const points = getRectanglePoints(rect).map((point) =>
    applyToPoint(rectToFootprintTransform, point),
  )
  const hasStroke = rect.has_stroke !== false
  const fill = rect.is_filled ?? false
  const stroke = new Stroke()
  stroke.width = hasStroke ? rect.stroke_width || 0.1 : 0
  stroke.type = hasStroke
    ? rect.is_stroke_dashed
      ? "dash"
      : "default"
    : "solid"
  const hasRoundedCorners = (rect.corner_radius ?? 0) > 0

  // KiCad fp_rect is sharp and axis-aligned in footprint-local coordinates.
  if (ccwRotationDegrees % 90 === 0 && !hasRoundedCorners) {
    return new FpRect({
      start: {
        x: Math.min(...points.map((point) => point.x)),
        y: Math.min(...points.map((point) => point.y)),
      },
      end: {
        x: Math.max(...points.map((point) => point.x)),
        y: Math.max(...points.map((point) => point.y)),
      },
      layer,
      stroke,
      fill,
    })
  }
  return new FpPoly({
    points,
    layer,
    stroke,
    fill,
    uuid: generateDeterministicUuid(
      rect.type === "pcb_note_rect"
        ? rect.pcb_note_rect_id
        : rect.pcb_fabrication_note_rect_id,
    ),
  })
}
