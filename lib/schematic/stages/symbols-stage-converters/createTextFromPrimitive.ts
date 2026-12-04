import {
  SymbolText,
  TextEffects,
  TextEffectsFont,
  TextEffectsJustify,
} from "kicadts"
import type { Matrix } from "transformation-matrix"
import { getTextJustificationFromAnchor } from "../utils/getTextJustificationFromAnchor"
import { parseColor } from "../utils/parseColor"
import {
  roundSchematicCoordinate,
  transformSymbolPoint,
} from "../utils/schematicCoordinates"

export function createTextFromPrimitive({
  schText,
  transform,
  scale,
}: {
  schText: {
    text: string
    x: number
    y: number
    fontSize: number
    anchor?: string
    rotation?: number
    color?: string
  }
  transform: Matrix
  scale: number
}): SymbolText {
  const symbolText = new SymbolText()

  const scaledPos = transformSymbolPoint(transform, {
    x: schText.x,
    y: schText.y,
  })

  symbolText.value = schText.text
  symbolText.at = [scaledPos.x, scaledPos.y, schText.rotation ?? 0]

  // Scale font size to match symbol scaling
  const scaledFontSize = roundSchematicCoordinate(schText.fontSize * scale)
  const font = new TextEffectsFont()
  font.size = { height: scaledFontSize, width: scaledFontSize }
  if (schText.color) {
    const parsedColor = parseColor(schText.color)
    if (parsedColor) {
      font.color = parsedColor
    }
  }
  const justify = getTextJustificationFromAnchor(schText.anchor)
  symbolText.effects = new TextEffects({
    font,
    justify: justify ? new TextEffectsJustify(justify) : undefined,
  })

  return symbolText
}
