import { describe, expect, test } from "bun:test"
import {
  SchematicSymbol,
  SymbolProperty,
  TextEffects,
  TextEffectsFont,
} from "kicadts"
import { applyKicadSymbolMetadataToSymbol } from "../lib/kicad-library/kicad-library-converter-utils/applyKicadSymbolMetadata"
import { renameKicadSymbol } from "../lib/kicad-library/kicad-library-converter-utils/renameKicadSymbol"
import { circleToPolygon } from "../lib/pcb/stages/utils/circleToPolygon"
import {
  createEllipseContour,
  triangulatePolygonWithHoles,
} from "../lib/pcb/stages/utils/custom-pad-geometry"

describe("applyKicadSymbolMetadataToSymbol", () => {
  test("preserves explicit thickness 0, rejects Infinity, and does not mutate existing fallback font", () => {
    const originalFont = new TextEffectsFont()
    originalFont.size = { width: 2, height: 2 }
    originalFont.thickness = 0.25

    const existingEffects = new TextEffects({ font: originalFont })
    const prop = new SymbolProperty({
      key: "Value",
      value: "10k",
      effects: existingEffects,
    })
    const symbol = new SchematicSymbol({
      libraryId: "TestSymbol",
      properties: [prop],
    })

    applyKicadSymbolMetadataToSymbol(symbol, {
      properties: {
        Value: {
          value: "20k",
          effects: {
            font: {
              size: { x: Number.POSITIVE_INFINITY, y: 1.5 },
              thickness: 0,
            },
          },
        },
      },
    })

    const updatedProp = symbol.properties.find((p) => p.key === "Value")!
    expect(updatedProp.effects?.font?.thickness).toBe(0)
    expect(updatedProp.effects?.font?.size?.width).toBe(1.27)
    expect(updatedProp.effects?.font?.size?.height).toBe(1.5)
    // Original fallback font must not be mutated in place
    expect(originalFont.thickness).toBe(0.25)
    expect(originalFont.size).toEqual({ width: 2, height: 2 })
  })
})

describe("renameKicadSymbol", () => {
  test("renames sub-symbols when libraryId has a library prefix and enforces unit underscore boundary", () => {
    const unit0 = new SchematicSymbol({ libraryId: "OldChip_0_1" })
    const unit1 = new SchematicSymbol({ libraryId: "OldChip_1_1" })
    const prefixed = new SchematicSymbol({
      libraryId: "custom_lib:OldChip",
      subSymbols: [unit0, unit1],
    })

    renameKicadSymbol({
      kicadSymbol: { symbolName: "OldChip", symbol: prefixed },
      newKicadSymbolName: "custom_lib:NewChip",
    })

    expect(prefixed.libraryId).toBe("custom_lib:NewChip")
    expect(unit0.libraryId).toBe("NewChip_0_1")
    expect(unit1.libraryId).toBe("NewChip_1_1")

    const ownUnit = new SchematicSymbol({ libraryId: "R_0_1" })
    const otherUnit = new SchematicSymbol({ libraryId: "Resistor_0_1" })
    const resistor = new SchematicSymbol({
      libraryId: "R",
      subSymbols: [ownUnit, otherUnit],
    })

    renameKicadSymbol({
      kicadSymbol: { symbolName: "R", symbol: resistor },
      newKicadSymbolName: "R_Custom",
    })

    expect(ownUnit.libraryId).toBe("R_Custom_0_1")
    expect(otherUnit.libraryId).toBe("Resistor_0_1")
  })
})

describe("custom-pad-geometry", () => {
  test("createEllipseContour rejects non-finite dimensions/center and invalid segmentCount", () => {
    expect(() =>
      createEllipseContour({
        center: { x: 0, y: 0 },
        width: Number.NaN,
        height: 2,
      }),
    ).toThrow()

    expect(() =>
      createEllipseContour({
        center: { x: Number.POSITIVE_INFINITY, y: 0 },
        width: 2,
        height: 2,
      }),
    ).toThrow()

    expect(() =>
      createEllipseContour({
        center: { x: 0, y: 0 },
        width: 2,
        height: 2,
        segmentCount: 2,
      }),
    ).toThrow()

    expect(() =>
      createEllipseContour({
        center: { x: 0, y: 0 },
        width: 2,
        height: 2,
        segmentCount: 4.5,
      }),
    ).toThrow()
  })

  test("triangulatePolygonWithHoles ignores empty hole contours cleanly", () => {
    const square = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]
    const baseline = triangulatePolygonWithHoles(square)
    const withEmptyHole = triangulatePolygonWithHoles(square, [[], []])

    expect(withEmptyHole).toEqual(baseline)
    expect(triangulatePolygonWithHoles(square.slice(0, 2))).toEqual([])
  })
})

describe("circleToPolygon", () => {
  test("rejects non-positive or non-finite radius and non-finite center coordinates", () => {
    expect(() => circleToPolygon({ x: 0, y: 0 }, 0)).toThrow(RangeError)
    expect(() => circleToPolygon({ x: 0, y: 0 }, -1)).toThrow(RangeError)
    expect(() => circleToPolygon({ x: 0, y: 0 }, Number.NaN)).toThrow(
      RangeError,
    )
    expect(() =>
      circleToPolygon({ x: Number.POSITIVE_INFINITY, y: 0 }, 1),
    ).toThrow(RangeError)
  })
})
