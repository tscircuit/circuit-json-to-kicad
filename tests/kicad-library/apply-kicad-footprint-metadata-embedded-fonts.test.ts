import { expect, test } from "bun:test"
import { applyKicadFootprintMetadata } from "lib/kicad-library/kicad-library-converter-utils/applyKicadFootprintMetadata"

const BASE_FOOTPRINT = `(footprint
  "CustomPart"
  (version 20240108)
  (generator pcbnew)
  (generator_version "8.0")
  (layer F.Cu)
  (at 0 0 0)
  (embedded_fonts no)
)`

test("applyKicadFootprintMetadata applies embeddedFonts true and false", () => {
  const withEmbedded = applyKicadFootprintMetadata(
    BASE_FOOTPRINT,
    { embeddedFonts: true },
    "CustomPart",
  )
  expect(withEmbedded).toContain("(embedded_fonts yes)")

  const withoutEmbedded = applyKicadFootprintMetadata(
    withEmbedded,
    { embeddedFonts: false },
    "CustomPart",
  )
  expect(withoutEmbedded).toContain("(embedded_fonts no)")
})

test("applyKicadFootprintMetadata creates attr node when applying attributes to a footprint without attr", () => {
  const result = applyKicadFootprintMetadata(
    BASE_FOOTPRINT,
    {
      attributes: {
        smd: true,
        exclude_from_bom: true,
        exclude_from_pos_files: true,
      },
    },
    "CustomPart",
  )

  expect(result).toContain("smd")
  expect(result).toContain("exclude_from_bom")
  expect(result).toContain("exclude_from_pos_files")
})
