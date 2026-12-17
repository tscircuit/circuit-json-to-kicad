import type {
  CircuitJson,
  SchematicArc as CircuitSchematicArc,
  SchematicCircle as CircuitSchematicCircle,
  SchematicLine as CircuitSchematicLine,
  SchematicPath as CircuitSchematicPath,
  SchematicRect as CircuitSchematicRect,
  SchematicText as CircuitSchematicText,
} from "circuit-json"
import type { KicadSch } from "kicadts"
import {
  Polyline,
  Pts,
  SchematicArc,
  SchematicRectangle,
  SchematicText,
  Stroke,
  SymbolArcFill,
  SymbolRectangleFill,
  TextEffects,
  TextEffectsFont,
  TextEffectsJustify,
  Uuid,
  Xy,
} from "kicadts"
import { applyToPoint } from "transformation-matrix"
import { ConverterStage } from "../../types"
import { getSchematicArcPoints } from "../getSchematicArcPoints"
import { createInlineTraceLabel } from "./utils/createInlineTraceLabel"
import { getTextJustificationFromAnchor } from "./utils/getTextJustificationFromAnchor"
import { getKicadTextSize } from "./utils/getKicadTextSize"
import { parseColor } from "./utils/parseColor"

const DEFAULT_SECTION_TEXT_SIZE_MM = 1.27
const DEFAULT_SECTION_LINE_COLOR = { r: 0, g: 0, b: 0, a: 1 } as const
const DEFAULT_SECTION_TEXT_COLOR = { r: 0, g: 0, b: 0, a: 1 } as const

const isStandaloneSchematicElement = (
  element:
    | CircuitSchematicArc
    | CircuitSchematicCircle
    | CircuitSchematicLine
    | CircuitSchematicPath
    | CircuitSchematicRect
    | CircuitSchematicText,
): boolean =>
  !element.schematic_component_id &&
  !("schematic_symbol_id" in element && element.schematic_symbol_id)

export class AddSchematicGraphicsStage extends ConverterStage<
  CircuitJson,
  KicadSch
> {
  override _step(): void {
    const { kicadSch, db } = this.ctx

    if (!kicadSch) {
      throw new Error("KicadSch instance not initialized in context")
    }

    if (!this.ctx.c2kMatSch) {
      this.finished = true
      return
    }

    const schematicLines = (db.schematic_line?.list() || []).filter(
      isStandaloneSchematicElement,
    )
    const schematicArcs = (db.schematic_arc?.list() || []).filter(
      isStandaloneSchematicElement,
    )
    const schematicCircles = (db.schematic_circle?.list() || []).filter(
      isStandaloneSchematicElement,
    )
    const schematicTexts = (db.schematic_text?.list() || []).filter(
      isStandaloneSchematicElement,
    )
    const schematicRects = (db.schematic_rect?.list() || []).filter(
      isStandaloneSchematicElement,
    )
    const schematicPaths = (db.schematic_path?.list() || []).filter(
      isStandaloneSchematicElement,
    )

    if (
      schematicLines.length === 0 &&
      schematicArcs.length === 0 &&
      schematicCircles.length === 0 &&
      schematicTexts.length === 0 &&
      schematicRects.length === 0 &&
      schematicPaths.length === 0
    ) {
      this.finished = true
      return
    }

    if (schematicArcs.length > 0) {
      const arcs = kicadSch.arcs || []
      for (const arc of schematicArcs) {
        const points = getSchematicArcPoints(arc)
        const start = applyToPoint(this.ctx.c2kMatSch, points.start)
        const mid = applyToPoint(this.ctx.c2kMatSch, points.mid)
        const end = applyToPoint(this.ctx.c2kMatSch, points.end)

        const stroke = new Stroke()
        stroke.width =
          (arc.stroke_width ?? 0) * (this.ctx.kicadSchematicScaleFactor ?? 1)
        stroke.type = arc.is_dashed ? "dash" : "default"
        stroke.color = parseColor(arc.color) ?? DEFAULT_SECTION_LINE_COLOR

        const fill = new SymbolArcFill()
        fill.type = "none"

        arcs.push(
          new SchematicArc({
            start,
            mid,
            end,
            stroke,
            fill,
            uuid: crypto.randomUUID(),
          }),
        )
      }
      kicadSch.arcs = arcs
    }

    if (schematicCircles.length > 0) {
      const arcs = kicadSch.arcs || []
      for (const circle of schematicCircles) {
        const radius = circle.radius ?? 0
        if (radius <= 0) continue

        const cx = circle.center.x
        const cy = circle.center.y
        const right = applyToPoint(this.ctx.c2kMatSch, {
          x: cx + radius,
          y: cy,
        })
        const top = applyToPoint(this.ctx.c2kMatSch, {
          x: cx,
          y: cy + radius,
        })
        const left = applyToPoint(this.ctx.c2kMatSch, {
          x: cx - radius,
          y: cy,
        })
        const bottom = applyToPoint(this.ctx.c2kMatSch, {
          x: cx,
          y: cy - radius,
        })

        const strokeWidth =
          (circle.stroke_width ?? 0) * (this.ctx.kicadSchematicScaleFactor ?? 1)
        const strokeType = circle.is_dashed ? "dash" : "default"
        const strokeColor =
          parseColor(circle.color) ?? DEFAULT_SECTION_LINE_COLOR
        const fillColor = circle.fill_color
          ? parseColor(circle.fill_color)
          : undefined
        const fillType = circle.is_filled
          ? fillColor
            ? "color"
            : "background"
          : "none"

        const semicircles = [
          { start: right, mid: top, end: left },
          { start: left, mid: bottom, end: right },
        ]
        for (const semi of semicircles) {
          const stroke = new Stroke()
          stroke.width = strokeWidth
          stroke.type = strokeType
          stroke.color = strokeColor

          const fill = new SymbolArcFill()
          fill.type = fillType
          if (fillColor) fill.color = fillColor

          arcs.push(
            new SchematicArc({
              start: semi.start,
              mid: semi.mid,
              end: semi.end,
              stroke,
              fill,
              uuid: crypto.randomUUID(),
            }),
          )
        }
      }
      kicadSch.arcs = arcs
    }

    if (schematicLines.length > 0) {
      const polylines = kicadSch.polylines || []
      for (const line of schematicLines) {
        const start = applyToPoint(this.ctx.c2kMatSch, {
          x: line.x1,
          y: line.y1,
        })
        const end = applyToPoint(this.ctx.c2kMatSch, {
          x: line.x2,
          y: line.y2,
        })

        const polyline = new Polyline()
        polyline.points = new Pts([
          new Xy(start.x, start.y),
          new Xy(end.x, end.y),
        ])

        const stroke = new Stroke()
        stroke.width =
          (line.stroke_width ?? 0) * (this.ctx.kicadSchematicScaleFactor ?? 1)
        stroke.type = line.is_dashed ? "dash" : "default"
        stroke.color = parseColor(line.color) ?? DEFAULT_SECTION_LINE_COLOR
        polyline.stroke = stroke
        polyline.uuid = new Uuid(crypto.randomUUID())

        polylines.push(polyline)
      }
      kicadSch.polylines = polylines
    }

    if (schematicPaths.length > 0) {
      const polylines = kicadSch.polylines || []
      for (const path of schematicPaths) {
        if (path.points.length < 2) continue

        const stroke = new Stroke()
        stroke.width =
          (path.stroke_width ?? 0) * (this.ctx.kicadSchematicScaleFactor ?? 1)
        stroke.type = path.is_dashed ? "dash" : "default"
        stroke.color =
          parseColor(path.stroke_color ?? "") ?? DEFAULT_SECTION_LINE_COLOR

        polylines.push(
          new Polyline({
            points: new Pts(
              path.points.map((point) => {
                const transformed = applyToPoint(this.ctx.c2kMatSch!, point)
                return new Xy(transformed.x, transformed.y)
              }),
            ),
            stroke,
            uuid: crypto.randomUUID(),
          }),
        )
      }
      kicadSch.polylines = polylines
    }

    if (schematicRects.length > 0) {
      const rectangles = kicadSch.rectangles || []
      for (const rect of schematicRects) {
        const halfWidth = rect.width / 2
        const halfHeight = rect.height / 2
        const firstCorner = applyToPoint(this.ctx.c2kMatSch, {
          x: rect.center.x - halfWidth,
          y: rect.center.y - halfHeight,
        })
        const secondCorner = applyToPoint(this.ctx.c2kMatSch, {
          x: rect.center.x + halfWidth,
          y: rect.center.y + halfHeight,
        })

        const stroke = new Stroke()
        stroke.width =
          (rect.stroke_width ?? 0) * (this.ctx.kicadSchematicScaleFactor ?? 1)
        stroke.type = rect.is_dashed ? "dash" : "default"
        stroke.color = parseColor(rect.color) ?? DEFAULT_SECTION_LINE_COLOR

        const fill = new SymbolRectangleFill()
        const fillColor = rect.fill_color
          ? parseColor(rect.fill_color)
          : undefined
        fill.type = rect.is_filled
          ? fillColor
            ? "color"
            : "background"
          : "none"
        if (fillColor) fill.color = fillColor

        rectangles.push(
          new SchematicRectangle({
            start: {
              x: Math.min(firstCorner.x, secondCorner.x),
              y: Math.min(firstCorner.y, secondCorner.y),
            },
            end: {
              x: Math.max(firstCorner.x, secondCorner.x),
              y: Math.max(firstCorner.y, secondCorner.y),
            },
            stroke,
            fill,
            uuid: crypto.randomUUID(),
          }),
        )
      }
      kicadSch.rectangles = rectangles
    }

    if (schematicTexts.length > 0) {
      const texts = kicadSch.texts || []
      const labels = kicadSch.labels
      for (const text of schematicTexts) {
        const inlineLabel = createInlineTraceLabel({
          text,
          db,
          transform: this.ctx.c2kMatSch,
          fontSize: DEFAULT_SECTION_TEXT_SIZE_MM,
          connectionGrid: this.ctx.schematicConnectionGrid,
        })
        if (inlineLabel) {
          labels.push(inlineLabel)
          continue
        }
        const isInlineTraceText = "source_trace_id" in text
        const position = applyToPoint(this.ctx.c2kMatSch, {
          x: text.position?.x ?? 0,
          y: text.position?.y ?? 0,
        })

        const font = new TextEffectsFont()
        if (isInlineTraceText) {
          font.size = {
            height: DEFAULT_SECTION_TEXT_SIZE_MM,
            width: DEFAULT_SECTION_TEXT_SIZE_MM,
          }
          font.color = DEFAULT_SECTION_TEXT_COLOR
        } else {
          font.size = getKicadTextSize({
            fontSize: text.font_size,
            scaleFactor: this.ctx.kicadSchematicScaleFactor ?? 1,
          })
          font.color = parseColor(text.color) ?? DEFAULT_SECTION_TEXT_COLOR
        }

        const justify = getTextJustificationFromAnchor(text.anchor)
        const effects = new TextEffects({
          font,
          hiddenText: false,
          justify: justify ? new TextEffectsJustify(justify) : undefined,
        })

        const schematicText = new SchematicText({
          value: text.text || "",
          at: [position.x, position.y, text.rotation || 0],
          excludeFromSim: false,
          effects,
          uuid: new Uuid(crypto.randomUUID()),
        })

        texts.push(schematicText)
      }
      kicadSch.texts = texts
      kicadSch.labels = labels
    }

    this.finished = true
  }

  override getOutput(): KicadSch {
    return this.ctx.kicadSch!
  }
}
