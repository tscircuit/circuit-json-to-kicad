const DEFAULT_NET_LABEL_FONT_SIZE_MM = 1.27
// KiCad's stroke font specifies cap height; kicad-to-circuit-json scales it
// by 4/3 em into Circuit JSON schematic units.
const KICAD_CAP_HEIGHT_PER_EM = 3 / 4

export function resolveNetLabelFontSizeMm(params: {
  fontSize?: number
  kicadSchematicScaleFactor?: number
}): number {
  const { fontSize, kicadSchematicScaleFactor } = params

  if (
    typeof fontSize !== "number" ||
    !Number.isFinite(fontSize) ||
    fontSize <= 0
  ) {
    return DEFAULT_NET_LABEL_FONT_SIZE_MM
  }

  const scaleFactor =
    typeof kicadSchematicScaleFactor === "number" &&
    Number.isFinite(kicadSchematicScaleFactor) &&
    kicadSchematicScaleFactor > 0
      ? kicadSchematicScaleFactor
      : 1

  const fontSizeMm = fontSize * KICAD_CAP_HEIGHT_PER_EM * scaleFactor
  return Number(fontSizeMm.toFixed(6))
}
