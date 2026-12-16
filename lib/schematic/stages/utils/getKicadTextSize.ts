// A KiCad text size is the height of a capital letter. A Circuit JSON font_size
// is the size of the whole font, which KiCad takes as 4/3 of that. This is the
// reverse of getSchematicFontSize in kicad-to-circuit-json.
const KICAD_TEXT_SIZE_PER_FONT_SIZE = 3 / 4

// KiCad's stroke font is wider than the sans-serif font of the schematic SVG.
// Measured on 146 notes: at this ratio both are equally wide, within 12 %.
const KICAD_TEXT_WIDTH_PER_HEIGHT = 0.8

const MINIMUM_KICAD_TEXT_HEIGHT_MM = 0.01

/** Size of a KiCad text that is drawn as large as a Circuit JSON font_size. */
export function getKicadTextSize({
  fontSize,
  scaleFactor,
}: {
  fontSize: number
  /** Millimetres on the KiCad sheet per schematic unit */
  scaleFactor: number
}): { height: number; width: number } {
  const height = Math.max(
    MINIMUM_KICAD_TEXT_HEIGHT_MM,
    fontSize * scaleFactor * KICAD_TEXT_SIZE_PER_FONT_SIZE,
  )
  return { height, width: height * KICAD_TEXT_WIDTH_PER_HEIGHT }
}
