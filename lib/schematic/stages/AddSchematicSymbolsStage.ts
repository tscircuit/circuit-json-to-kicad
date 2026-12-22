import { applySymbolProperty } from "../../kicad-library/kicad-library-converter-utils/applyKicadSymbolMetadata"
import { getPhysicalPinName } from "../../utils/getPhysicalPinName"
import type {
  CircuitJson,
  SchematicComponent,
  SchematicText,
} from "circuit-json"
import { formatSiUnit } from "format-si-unit"
import type { KicadSch } from "kicadts"
import {
  EmbeddedFonts,
  NoConnect,
  SchematicSymbol,
  SymbolInstancePath,
  SymbolInstances,
  SymbolInstancesProject,
  SymbolLibId,
  SymbolPin,
  SymbolPinNames,
  SymbolPinNumbers,
  SymbolProperty,
  TextEffects,
  TextEffectsFont,
  TextEffectsJustify,
  Uuid,
} from "kicadts"
import { applyToPoint, compose, translate } from "transformation-matrix"
import { type ConverterContext, ConverterStage } from "../../types"
import { getReferenceDesignator } from "../../utils/getKicadCompatibleComponentName"
import { getSchematicSymbolData } from "../getSchematicSymbolData"
import { resolveSchematicComponentSymbol } from "../resolveSchematicComponentSymbol"
import { getKicadTextSize } from "./utils/getKicadTextSize"
import {
  getTextJustificationFromAnchor,
  type TextJustification,
} from "./utils/getTextJustificationFromAnchor"

const DEFAULT_PROPERTY_FONT_SIZE = 1.27

type SourceComponent = Extract<
  CircuitJson[number],
  { type: "source_component" }
>

/**
 * Adds schematic symbol instances (placed components) to the schematic
 */
export class AddSchematicSymbolsStage extends ConverterStage<
  CircuitJson,
  KicadSch
> {
  override _step(): void {
    const { kicadSch, db } = this.ctx

    // Get all schematic components
    const schematicComponents = db.schematic_component.list()

    if (schematicComponents.length === 0) {
      this.finished = true
      return
    }

    const symbols: SchematicSymbol[] = []
    const noConnects: NoConnect[] = []

    // Place each component on the schematic
    for (const schematicComponent of schematicComponents) {
      const sourceComponent = schematicComponent.source_component_id
        ? db.source_component.get(schematicComponent.source_component_id)
        : null

      if (!sourceComponent) continue

      const symbolContext = resolveSchematicComponentSymbol({
        circuitJson: this.ctx.circuitJson,
        schematicComponent,
        sourceComponent,
        cadComponents: db.cad_component?.list?.() ?? [],
      })
      const {
        schematicSymbol,
        schematicSymbolId,
        hasLinkedSymbolPrimitives,
        usesComponentLevelSymbolPrimitives,
        libraryId,
      } = symbolContext

      // Transform circuit-json coordinates to KiCad coordinates using c2kMatSch
      if (!this.ctx.c2kMatSch) continue
      const { x, y } = applyToPoint(this.ctx.c2kMatSch, {
        x: schematicComponent.center.x,
        y: schematicComponent.center.y,
      })

      const uuid = crypto.randomUUID()

      const symbol = new SchematicSymbol({
        at: [x, y, 0],
        unit: 1,
        excludeFromSim: false,
        inBom: true,
        onBoard: true,
        dnp: false,
        uuid: uuid,
        // Circuit JSON already supplies the intended field positions. Marking
        // these fields as autoplaced lets KiCad rearrange them on load and
        // breaks their alignment with pins and net labels.
        fieldsAutoplaced: false,
      })

      const symLibId = new SymbolLibId(
        this.ctx.schematicComponentLibraryIds?.get(
          schematicComponent.schematic_component_id,
        ) ?? libraryId,
      )
      ;(symbol as any)._sxLibId = symLibId

      // Get component metadata
      const { reference, value, description } = this.getComponentMetadata(
        sourceComponent,
        schematicComponent,
      )
      const hasManufacturerValueForValuePlacement =
        (sourceComponent.ftype === "simple_chip" ||
          sourceComponent.ftype === "simple_connector") &&
        Boolean(sourceComponent.manufacturer_part_number)

      // Get text positions from schematic symbol definition
      const { refTextPos, valTextPos, refJustify, valJustify } =
        this.getTextPositions({
          schematicComponent,
          placeValueAtNamePosition: hasManufacturerValueForValuePlacement,
          isCustomSymbol: hasLinkedSymbolPrimitives,
          reference,
          value,
        })

      const symbolMetadata = schematicSymbol
        ? schematicSymbol.metadata?.kicad_symbol
        : schematicComponent.metadata?.kicad_symbol

      // Match the resolved {REF} label within this custom symbol instance.
      // AddLibrarySymbolsStage omits the same label from the shared drawing.
      let customReferenceText: SchematicText | undefined
      if (schematicSymbolId && sourceComponent.name) {
        customReferenceText = db.schematic_text
          .list()
          .find(
            (text) =>
              text.schematic_symbol_id === schematicSymbolId &&
              text.text === sourceComponent.name,
          )
      }
      const customReferencePosition = this.getTextPosition(customReferenceText)
      const referencePosition = customReferencePosition?.position ?? refTextPos
      const referenceSize = customReferenceText
        ? getKicadTextSize({
            fontSize: customReferenceText.font_size,
            scaleFactor: this.ctx.kicadSchematicScaleFactor!,
          })
        : DEFAULT_PROPERTY_FONT_SIZE

      // Add properties for this instance, applying metadata if available
      const refMeta = symbolMetadata?.properties?.Reference
      const hideGeneratedCustomReference =
        Boolean(schematicSymbolId) || usesComponentLevelSymbolPrimitives
      const referenceProperty = new SymbolProperty({
        key: "Reference",
        value: refMeta?.value ?? reference,
        id: 0,
        at: [
          referencePosition.x,
          referencePosition.y,
          customReferenceText?.rotation ?? 0,
        ],
        effects: this.createTextEffects(
          refMeta?.effects?.font?.size?.x ?? referenceSize,
          {
            hide:
              refMeta?.effects?.hide ??
              (hideGeneratedCustomReference && !customReferenceText),
            justify: customReferencePosition?.justify ?? refJustify,
          },
        ),
      })

      const hideValue =
        Boolean(schematicSymbolId) ||
        usesComponentLevelSymbolPrimitives ||
        (sourceComponent.ftype === "simple_chip" &&
          !hasManufacturerValueForValuePlacement) ||
        (sourceComponent.ftype === "simple_diode" &&
          !schematicComponent.symbol_display_value) ||
        sourceComponent.ftype === "simple_pin_header" ||
        sourceComponent.ftype === "simple_test_point"
      const valMeta = symbolMetadata?.properties?.Value
      const valueProperty = new SymbolProperty({
        key: "Value",
        value: valMeta?.value ?? value,
        id: 1,
        at: [valTextPos.x, valTextPos.y, 0],
        effects: this.createTextEffects(
          Number(valMeta?.effects?.font?.size?.x ?? DEFAULT_PROPERTY_FONT_SIZE),
          { hide: valMeta?.effects?.hide ?? hideValue, justify: valJustify },
        ),
      })

      const fpMeta = symbolMetadata?.properties?.Footprint
      const footprintProperty = new SymbolProperty({
        key: "Footprint",
        value: fpMeta?.value ?? "",
        id: 2,
        at: [x - 1.778, y, 90],
        effects: this.createTextEffects(DEFAULT_PROPERTY_FONT_SIZE, {
          hide: fpMeta?.effects?.hide ?? true,
        }),
      })

      const dsMeta = symbolMetadata?.properties?.Datasheet
      const datasheetProperty = new SymbolProperty({
        key: "Datasheet",
        value: dsMeta?.value ?? "~",
        id: 3,
        at: [x, y, 0],
        effects: this.createTextEffects(DEFAULT_PROPERTY_FONT_SIZE, {
          hide: dsMeta?.effects?.hide ?? true,
        }),
      })

      const descMeta = symbolMetadata?.properties?.Description
      const descriptionProperty = new SymbolProperty({
        key: "Description",
        value: descMeta?.value ?? description,
        id: 4,
        at: [x, y, 0],
        effects: this.createTextEffects(DEFAULT_PROPERTY_FONT_SIZE, {
          hide: descMeta?.effects?.hide ?? true,
        }),
      })

      symbol.properties.push(
        referenceProperty,
        valueProperty,
        footprintProperty,
        datasheetProperty,
        descriptionProperty,
      )

      // Add ki_keywords property if provided in metadata
      const kwMeta = symbolMetadata?.properties?.ki_keywords
      if (kwMeta?.value) {
        const keywordsProperty = new SymbolProperty({
          key: "ki_keywords",
          value: kwMeta.value,
          id: 5,
          at: [x, y, 0],
          effects: this.createTextEffects(DEFAULT_PROPERTY_FONT_SIZE, {
            hide: kwMeta.effects?.hide ?? true,
          }),
        })
        symbol.properties.push(keywordsProperty)
      }

      // Add ki_fp_filters property if provided in metadata
      const fpFilterMeta = symbolMetadata?.properties?.ki_fp_filters
      if (fpFilterMeta?.value) {
        const fpFiltersProperty = new SymbolProperty({
          key: "ki_fp_filters",
          value: fpFilterMeta.value,
          id: 6,
          at: [x, y, 0],
          effects: this.createTextEffects(DEFAULT_PROPERTY_FONT_SIZE, {
            hide: fpFilterMeta.effects?.hide ?? true,
          }),
        })
        symbol.properties.push(fpFiltersProperty)
      }

      const builtInPropertyNames = new Set([
        "Reference",
        "Value",
        "Footprint",
        "Datasheet",
        "Description",
        "ki_keywords",
        "ki_fp_filters",
      ])
      let nextPropertyId = 7
      for (const propertyMeta of Object.values(
        symbolMetadata?.properties ?? {},
      )) {
        const propertyId = Number(propertyMeta?.id)
        if (Number.isFinite(propertyId)) {
          nextPropertyId = Math.max(nextPropertyId, propertyId + 1)
        }
      }
      for (const [key, propertyMeta] of Object.entries(
        symbolMetadata?.properties ?? {},
      )) {
        if (!propertyMeta || builtInPropertyNames.has(key)) continue
        applySymbolProperty({
          symbol,
          key,
          propertyMeta: {
            ...propertyMeta,
            id: propertyMeta.id ?? nextPropertyId++,
            at: propertyMeta.at ?? { x, y, rotation: 0 },
            effects: { hide: true, ...propertyMeta.effects },
          },
        })
      }

      // Apply additional symbol metadata fields
      if (symbolMetadata) {
        // Apply inBom if provided
        if (symbolMetadata.inBom !== undefined) {
          symbol.inBom = symbolMetadata.inBom
        }

        // Apply onBoard if provided
        if (symbolMetadata.onBoard !== undefined) {
          symbol.onBoard = symbolMetadata.onBoard
        }

        // Apply excludeFromSim if provided
        if (symbolMetadata.excludeFromSim !== undefined) {
          symbol.excludeFromSim = symbolMetadata.excludeFromSim
        }

        // Apply pinNames if provided
        if (symbolMetadata.pinNames) {
          const pinNames = new SymbolPinNames()
          if (symbolMetadata.pinNames.offset !== undefined) {
            pinNames.offset = Number(symbolMetadata.pinNames.offset)
          }
          if (symbolMetadata.pinNames.hide !== undefined) {
            pinNames.hide = symbolMetadata.pinNames.hide
          }
          symbol.pinNames = pinNames
        }

        // Apply pinNumbers if provided
        if (symbolMetadata.pinNumbers) {
          const pinNumbers = new SymbolPinNumbers()
          if (symbolMetadata.pinNumbers.hide !== undefined) {
            pinNumbers.hide = symbolMetadata.pinNumbers.hide
          }
          symbol.pinNumbers = pinNumbers
        }

        // Apply embeddedFonts if provided
        if (symbolMetadata.embeddedFonts !== undefined) {
          symbol._sxEmbeddedFonts = new EmbeddedFonts(
            symbolMetadata.embeddedFonts,
          )
        }
      }

      // Keep fields at their existing offsets from the placed symbol.
      const placed = this.ctx.schematicComponentPositions?.get(
        schematicComponent.schematic_component_id,
      )
      if (placed) {
        const placementTransform = compose(
          translate(placed.x, placed.y),
          translate(-x, -y),
        )
        symbol.at = [placed.x, placed.y, 0]
        for (const property of symbol.properties) {
          if (!property.at) continue
          const position = applyToPoint(placementTransform, property.at)
          property.at.x = position.x
          property.at.y = position.y
        }
      }

      // Add pin instances with UUIDs based on schematic ports.
      // For custom symbols, use only ports with display_pin_label
      // For regular components, use all ports
      let schematicPorts = db.schematic_port
        .list()
        .filter(
          (p: any) =>
            p.schematic_component_id ===
            schematicComponent.schematic_component_id,
        )

      // If this is a custom symbol, filter to only ports with display_pin_label
      if (schematicSymbolId) {
        const customSymbolPorts = schematicPorts.filter(
          (p: any) => p.display_pin_label,
        )
        // Only use filtered ports if we found some
        if (customSymbolPorts.length > 0) {
          schematicPorts = customSymbolPorts
        }
      }

      // Sort by pin number or use index
      schematicPorts.sort(
        (a: any, b: any) => (a.pin_number || 0) - (b.pin_number || 0),
      )
      const libraryPins =
        kicadSch?.libSymbols?.symbols
          .find((librarySymbol) => librarySymbol.libraryId === libId)
          ?.subSymbols.flatMap((subSymbol) => subSymbol.pins) ?? []
      const instancePinNumbers = new Map<string, string>()

      for (let i = 0; i < schematicPorts.length; i++) {
        const port = schematicPorts[i]
        if (!port) continue
        const pin = new SymbolPin()
        // Use pin_number if available, otherwise use 1-based index
        pin.numberString =
          getPhysicalPinName(
            port.source_port_id
              ? db.source_port.get(port.source_port_id)
              : undefined,
          ) ?? `${port.pin_number || i + 1}`
        pin.uuid = crypto.randomUUID()
        symbol.pins.push(pin)
        instancePinNumbers.set(port.source_port_id, pin.numberString)
      }

      for (const sourcePort of db.source_port.list()) {
        if (
          !sourcePort.do_not_connect ||
          sourcePort.source_component_id !== sourceComponent.source_component_id
        )
          continue
        const pinNumber =
          instancePinNumbers.get(sourcePort.source_port_id) ??
          db.schematic_port
            .list()
            .find((port) => port.source_port_id === sourcePort.source_port_id)
            ?.pin_number?.toString() ??
          sourcePort.pin_number?.toString()
        const libraryPin = libraryPins.find(
          (candidate) => candidate.numberString === pinNumber,
        )
        if (!libraryPin?.at) continue
        // Symbol instances have zero rotation; their library pins already carry the source orientation.
        noConnects.push(
          new NoConnect({
            at: [x + libraryPin.at.x, y - libraryPin.at.y],
            uuid: crypto.randomUUID(),
          }),
        )
      }

      // Add instances section
      const instances = new SymbolInstances()
      const project = new SymbolInstancesProject("")
      const instancePathPrefix =
        this.ctx.symbolInstancePathPrefix ?? `/${kicadSch?.uuid?.value || ""}`
      const path = new SymbolInstancePath(instancePathPrefix)
      path.reference = reference
      path.unit = 1
      project.paths.push(path)
      instances.projects.push(project)
      symbol._sxInstances = instances

      symbols.push(symbol)
    }

    if (kicadSch) {
      kicadSch.symbols = symbols
      kicadSch.noConnects = [...kicadSch.noConnects, ...noConnects]
    }

    this.finished = true
  }

  /**
   * Get text positions from schematic symbol definition or schematic_text elements
   */
  private getTextPositions({
    schematicComponent,
    placeValueAtNamePosition,
    isCustomSymbol,
    reference,
    value,
  }: {
    schematicComponent: SchematicComponent
    placeValueAtNamePosition: boolean
    isCustomSymbol: boolean
    reference: string
    value: string
  }): {
    refTextPos: { x: number; y: number }
    valTextPos: { x: number; y: number }
    refJustify?: TextJustification
    valJustify?: TextJustification
  } {
    const c2kMatSch = this.ctx.c2kMatSch!
    const symbolKicadPos = applyToPoint(c2kMatSch, {
      x: schematicComponent.center.x,
      y: schematicComponent.center.y,
    })
    const bodyEdge = applyToPoint(c2kMatSch, {
      x: schematicComponent.center.x,
      y:
        schematicComponent.center.y +
        (schematicComponent.size?.height || 1) / 2,
    })
    const componentHeightMm = Math.abs(bodyEdge.y - symbolKicadPos.y) * 2
    const referenceAboveBodyY = symbolKicadPos.y - componentHeightMm / 2 - 3
    const valueBelowBodyY = symbolKicadPos.y + componentHeightMm / 2 + 3

    if (isCustomSymbol) {
      const customHeightMm =
        (schematicComponent.size?.height || 1) *
        this.ctx.kicadSchematicScaleFactor!
      const refTextPos = {
        x: symbolKicadPos.x,
        y: symbolKicadPos.y - customHeightMm / 2 - 3,
      }
      const valTextPos = {
        x: symbolKicadPos.x,
        y: symbolKicadPos.y + customHeightMm / 2 + 3,
      }
      if (placeValueAtNamePosition) {
        return {
          refTextPos,
          valTextPos: { x: symbolKicadPos.x, y: symbolKicadPos.y },
        }
      }
      return { refTextPos, valTextPos }
    }

    // First check if there are schematic_text elements for this component
    const schematicTexts =
      this.ctx.db.schematic_text
        ?.list?.()
        ?.filter(
          (t) =>
            t.schematic_component_id ===
            schematicComponent.schematic_component_id,
        ) || []

    // Circuit JSON emits independent text primitives for component fields. Use
    // the matching field text rather than choosing the first primitive or
    // centering the field around the symbol: their positions encode the
    // schematic author's intended alignment.
    const referenceText = schematicTexts.find(
      (text) => reference.length > 0 && text.text === reference,
    )
    const valueText = schematicTexts.find(
      (text) => value.length > 0 && value !== reference && text.text === value,
    )
    const refTextPosFromCircuitJson = this.getTextPosition(referenceText)
    const valTextPosFromCircuitJson = this.getTextPosition(valueText)

    if (refTextPosFromCircuitJson || valTextPosFromCircuitJson) {
      return {
        refTextPos: refTextPosFromCircuitJson?.position ?? {
          x: symbolKicadPos.x,
          y: referenceAboveBodyY,
        },
        valTextPos: valTextPosFromCircuitJson?.position ?? {
          x: symbolKicadPos.x,
          y: valueBelowBodyY,
        },
        refJustify: refTextPosFromCircuitJson?.justify,
        valJustify: valTextPosFromCircuitJson?.justify,
      }
    }

    const refText = schematicTexts.find((t) => t.text && t.text.length > 0)

    if (refText) {
      // Use the schematic_text position for reference
      const nameTextPos = this.getTextPosition(refText)!.position

      if (placeValueAtNamePosition) {
        return {
          refTextPos: { x: symbolKicadPos.x, y: referenceAboveBodyY },
          valTextPos: nameTextPos,
        }
      }

      const refTextPos = nameTextPos
      const valTextPos = { x: symbolKicadPos.x, y: valueBelowBodyY }
      return { refTextPos, valTextPos }
    }

    const symbolName = schematicComponent.symbol_name
    if (!symbolName) {
      return {
        refTextPos: { x: symbolKicadPos.x, y: referenceAboveBodyY },
        valTextPos: { x: symbolKicadPos.x, y: valueBelowBodyY },
      }
    }
    const symbol = getSchematicSymbolData(symbolName)

    // Default positions if symbol not found
    if (!symbol) {
      return {
        refTextPos: { x: symbolKicadPos.x, y: referenceAboveBodyY },
        valTextPos: { x: symbolKicadPos.x, y: valueBelowBodyY },
      }
    }

    // Find text primitives for REF and VAL
    let refTextPrimitive = null
    let valTextPrimitive = null

    for (const primitive of symbol.primitives) {
      if (primitive.type === "text") {
        if (primitive.text === "{REF}") {
          refTextPrimitive = primitive
        } else if (primitive.text === "{VAL}") {
          valTextPrimitive = primitive
        }
      }
    }

    // Calculate text positions by transforming the symbol-relative positions
    // Need to subtract symbol center to match the normalized geometry
    const symbolCenter = symbol.center || { x: 0, y: 0 }

    const refTextPos = refTextPrimitive
      ? applyToPoint(c2kMatSch, {
          x:
            schematicComponent.center.x + (refTextPrimitive.x - symbolCenter.x),
          y:
            schematicComponent.center.y + (refTextPrimitive.y - symbolCenter.y),
        })
      : { x: symbolKicadPos.x, y: referenceAboveBodyY }

    const valTextPos = valTextPrimitive
      ? applyToPoint(c2kMatSch, {
          x:
            schematicComponent.center.x + (valTextPrimitive.x - symbolCenter.x),
          y:
            schematicComponent.center.y + (valTextPrimitive.y - symbolCenter.y),
        })
      : { x: symbolKicadPos.x, y: valueBelowBodyY }

    // Text positions are anchor points, not centers. Preserve the primitive's
    // alignment so longer fields grow away from the symbol instead of across it.
    return {
      refTextPos,
      valTextPos,
      refJustify: getTextJustificationFromAnchor(refTextPrimitive?.anchor),
      valJustify: getTextJustificationFromAnchor(valTextPrimitive?.anchor),
    }
  }

  private getTextPosition(text?: SchematicText) {
    if (!text) return undefined
    return {
      position: applyToPoint(this.ctx.c2kMatSch!, text.position),
      justify: getTextJustificationFromAnchor(text.anchor),
    }
  }

  /**
   * Get component metadata (reference, value, description)
   */
  private getComponentMetadata(
    sourceComp: SourceComponent,
    schematicComp: SchematicComponent,
  ): {
    reference: string
    value: string
    description: string
  } {
    const name = sourceComp.name || "?"
    const reference = getReferenceDesignator(sourceComp)

    if (sourceComp.ftype === "simple_resistor") {
      return {
        reference,
        value: sourceComp.display_resistance || "R",
        description: "Resistor",
      }
    }

    if (sourceComp.ftype === "simple_capacitor") {
      return {
        reference,
        value: sourceComp.display_capacitance || "C",
        description: "Capacitor",
      }
    }

    if (sourceComp.ftype === "simple_inductor") {
      return {
        reference,
        value: sourceComp.display_inductance || "L",
        description: "Inductor",
      }
    }

    if (sourceComp.ftype === "simple_crystal") {
      const frequencyDisplay = `${formatSiUnit(sourceComp.frequency)}Hz`
      const loadCapacitanceDisplay = sourceComp.load_capacitance
        ? ` / ${formatSiUnit(sourceComp.load_capacitance)}F`
        : ""

      return {
        reference,
        value: `${frequencyDisplay}${loadCapacitanceDisplay}`,
        description: "Crystal oscillator",
      }
    }

    if (sourceComp.ftype === "simple_diode") {
      return {
        reference,
        value: sourceComp.manufacturer_part_number || "",
        description: "Diode",
      }
    }

    if (sourceComp.ftype === "simple_chip") {
      return {
        reference,
        value: sourceComp.manufacturer_part_number || "",
        description: "Integrated Circuit",
      }
    }
    if (sourceComp.ftype === "simple_led") {
      return {
        reference,
        value: sourceComp.manufacturer_part_number || "",
        description: "LED",
      }
    }
    if (sourceComp.ftype === "simple_switch") {
      return {
        reference,
        value: sourceComp.manufacturer_part_number || "",
        description: "Switch",
      }
    }
    if (sourceComp.ftype === "simple_potentiometer") {
      return {
        reference,
        value: sourceComp.display_max_resistance || "",
        description: "Potentiometer",
      }
    }
    if (sourceComp.ftype === "simple_connector") {
      return {
        reference,
        value: sourceComp.manufacturer_part_number || "",
        description: "Connector",
      }
    }

    // Default
    return {
      reference,
      value: schematicComp.symbol_display_value ?? name,
      description: "Component",
    }
  }

  /**
   * Creates text effects for properties
   */
  private createTextEffects(
    size: number | { height: number; width: number },
    {
      hide = false,
      justify,
    }: { hide?: boolean; justify?: TextJustification } = {},
  ): TextEffects {
    const font = new TextEffectsFont()
    font.size = typeof size === "number" ? { height: size, width: size } : size

    const justifyObj = justify ? new TextEffectsJustify(justify) : undefined

    const effects = new TextEffects({
      font: font,
      hiddenText: hide,
      justify: justifyObj,
    })

    return effects
  }

  override getOutput(): KicadSch {
    if (!this.ctx.kicadSch) {
      throw new Error("kicadSch is not initialized")
    }
    return this.ctx.kicadSch
  }
}
