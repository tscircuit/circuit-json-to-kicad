import { SymbolText, TextEffects, TextEffectsFont } from "kicadts"
import type { Matrix } from "transformation-matrix"
import { getKicadTextSize } from "../utils/getKicadTextSize"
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
  symbolText.at = [scaledPos.x, scaledPos.y, 0]

  // Scale font size to match symbol scaling
  const size = getKicadTextSize({
    fontSize: schText.fontSize,
    scaleFactor: scale,
  })
  const font = new TextEffectsFont()
  font.size = {
    height: roundSchematicCoordinate(size.height),
    width: roundSchematicCoordinate(size.width),
  }
  symbolText.effects = new TextEffects({ font })

  return symbolText
}
