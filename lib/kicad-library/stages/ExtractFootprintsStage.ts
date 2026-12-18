import { applyCustomFootprintProperties } from "../../pcb/stages/utils/applyCustomFootprintProperties"
import type {
  CircuitJson,
  CadComponent,
  PcbComponent,
  SourceComponentBase,
} from "circuit-json"
import {
  parseKicadSexpr,
  KicadPcb,
  Footprint,
  FootprintModel,
  type FootprintPad,
  PadPrimitiveGrPoly,
  At,
  EmbeddedFonts,
  Property,
  TextEffects,
  TextEffectsFont,
} from "kicadts"
import { applyToPoint, rotateDEG } from "transformation-matrix"
import {
  ConverterStage,
  type ConverterContext,
  type KicadLibraryOutput,
  type FootprintEntry,
} from "../../types"
import {
  getKicadCompatibleComponentName,
  getReferenceDesignator,
} from "../../utils/getKicadCompatibleComponentName"
import { generateDeterministicUuid } from "../../pcb/stages/utils/generateDeterministicUuid"
import { applyInferredFootprintType } from "../../pcb/stages/utils/applyInferredFootprintType"

export const MODEL_CDN_BASE_URL = "https://modelcdn.tscircuit.com/jscad_models"

// KiCad footprint version and generator info
const KICAD_FP_VERSION = 20240108
const KICAD_FP_GENERATOR = "pcbnew"
const KICAD_FP_GENERATOR_VERSION = "8.0"
const ANGLE_EPSILON = 1e-6

const normalizeAngleDegrees = (angle: number): number => {
  const normalized = ((angle % 360) + 360) % 360
  for (const cardinal of [0, 90, 180, 270, 360]) {
    if (Math.abs(normalized - cardinal) <= ANGLE_EPSILON) {
      return cardinal === 360 ? 0 : cardinal
    }
  }
  return normalized
}

const isSymmetricPadShape = (shape?: string): boolean =>
  shape === "rect" || shape === "roundrect" || shape === "oval"

const rotatePadDrillOffset = (
  pad: FootprintPad,
  angleDegrees: number,
): void => {
  const offset = pad.drill?.offset
  if (!offset || !pad.drill) return
  const rotated = applyToPoint(rotateDEG(angleDegrees), {
    x: offset.x,
    y: offset.y,
  })
  pad.drill.offset = { x: rotated.x, y: rotated.y }
}

const unrotateCustomPadPrimitives = (
  pad: FootprintPad,
  deltaDegrees: number,
): boolean => {
  const graphics = pad.primitives?.graphics
  if (!graphics || graphics.length === 0) return false
  if (!graphics.every((graphic) => graphic instanceof PadPrimitiveGrPoly)) {
    return false
  }
  if (deltaDegrees !== 0) {
    const matrix = rotateDEG(deltaDegrees)
    for (const poly of graphics) {
      for (const contour of poly.contours) {
        for (const point of contour.points) {
          if ("x" in point && "y" in point) {
            const rotated = applyToPoint(matrix, { x: point.x, y: point.y })
            point.x = rotated.x
            point.y = rotated.y
          }
        }
      }
    }
  }
  if (pad.at) {
    pad.at.angle = 0
  }
  return true
}

const unrotatePadForLibrary = (
  pad: FootprintPad,
  footprintAngle: number,
): void => {
  if (!pad.at) return
  const currentPadAngle = pad.at.angle ?? 0

  if (pad.shape === "custom" && pad.primitives?.graphics.length) {
    const primitiveDelta = normalizeAngleDegrees(
      footprintAngle - currentPadAngle,
    )
    if (unrotateCustomPadPrimitives(pad, primitiveDelta)) {
      return
    }
  }

  // Circular pads with circular drills are orientation-invariant; keep angle 0
  // so footprint-local drill offsets are not rotated.
  if (pad.shape === "circle" && !pad.drill?.oval) {
    return
  }

  const relativeAngle = normalizeAngleDegrees(currentPadAngle - footprintAngle)

  if (isSymmetricPadShape(pad.shape)) {
    if (relativeAngle === 0 || relativeAngle === 180) {
      if (relativeAngle === 180) {
        rotatePadDrillOffset(pad, -180)
      }
      pad.at.angle = 0
      return
    }

    if (relativeAngle === 90 || relativeAngle === 270) {
      if (pad.size) {
        const { width, height } = pad.size
        pad.size.width = height
        pad.size.height = width
      }
      if (pad.drill?.oval && pad.drill.width !== undefined) {
        const { diameter, width } = pad.drill
        pad.drill.diameter = width
        pad.drill.width = diameter
      }
      rotatePadDrillOffset(pad, -relativeAngle)
      pad.at.angle = 0
      return
    }
  }

  pad.at.angle = relativeAngle
}

/**
 * Placed PCB footprints store pad and fp_text angles (plus custom polygon pad
 * primitives) in board-world orientation while graphics/positions are already
 * footprint-local. Remove the placed footprint angle before resetting (at 0 0 0).
 */
const unrotateFootprintElements = (
  footprint: Footprint,
  footprintAngle: number,
): void => {
  if (normalizeAngleDegrees(footprintAngle) === 0) return

  for (const pad of footprint.fpPads ?? []) {
    unrotatePadForLibrary(pad, footprintAngle)
  }

  for (const text of footprint.fpTexts ?? []) {
    if (text.position instanceof At) {
      text.position.angle = normalizeAngleDegrees(
        (text.position.angle ?? 0) - footprintAngle,
      )
    }
  }
}

/**
 * Browser-compatible basename extraction (handles both / and \ separators)
 */
export function getBasename(filePath: string): string {
  const parts = filePath.split(/[/\\]/)
  const base = parts[parts.length - 1] || filePath
  // Strip URL query parameters (e.g. ?cachebust_origin= added by tscircuit)
  return base.split("?")[0] || base
}

/**
 * Extracts footprints from the generated PCB content.
 */
export class ExtractFootprintsStage extends ConverterStage<
  CircuitJson,
  KicadLibraryOutput
> {
  /**
   * Iterates cad_components to build:
   * - customFootprintNames: footprints WITHOUT footprinter_string (custom inline)
   * - footprinterStrings: map of footprint name -> footprinter_string (for CDN model fallback)
   */
  private classifyFootprints(): {
    customFootprintNames: Set<string>
    footprinterStrings: Map<string, string>
  } {
    const customFootprintNames = new Set<string>()
    const footprinterStrings = new Map<string, string>()

    const cadComponents = this.ctx.db.cad_component?.list() ?? []
    const sourceComponents = this.ctx.db.source_component

    for (const cadComponent of cadComponents as CadComponent[]) {
      const sourceComp = cadComponent.source_component_id
        ? sourceComponents?.get(cadComponent.source_component_id)
        : null

      if (!sourceComp) continue

      const footprintName = getKicadCompatibleComponentName(
        sourceComp as SourceComponentBase,
        cadComponent,
      )

      if (cadComponent.footprinter_string) {
        footprinterStrings.set(footprintName, cadComponent.footprinter_string)
      } else {
        customFootprintNames.add(footprintName)

        // Also include metadata-provided footprintName (metadata may
        // rename libraryLink during intermediate PCB generation)
        const pcbComp = this.ctx.circuitJson.find(
          (el) =>
            el.type === "pcb_component" &&
            el.source_component_id === cadComponent.source_component_id,
        )
        if (
          pcbComp &&
          pcbComp.type === "pcb_component" &&
          pcbComp.metadata?.kicad_footprint?.footprintName
        ) {
          // Match the bare name used by sanitizeFootprint for library links.
          customFootprintNames.add(
            pcbComp.metadata.kicad_footprint.footprintName.split(":").pop()!,
          )
        }
      }
    }

    return { customFootprintNames, footprinterStrings }
  }

  override _step(): void {
    const kicadPcbString = this.ctx.kicadPcbString
    const fpLibraryName = this.ctx.fpLibraryName ?? "tscircuit"

    if (!kicadPcbString) {
      throw new Error(
        "PCB content not available. Run GenerateKicadSchAndPcbStage first.",
      )
    }

    const { customFootprintNames, footprinterStrings } =
      this.classifyFootprints()

    const uniqueFootprints = new Map<string, FootprintEntry>()

    try {
      const parsed = parseKicadSexpr(kicadPcbString)
      const pcb = parsed.find(
        (node): node is KicadPcb => node instanceof KicadPcb,
      )
      if (!pcb) {
        this.ctx.footprintEntries = []
        this.finished = true
        return
      }

      const footprints = pcb.footprints ?? []
      for (const footprint of footprints) {
        const footprintEntry = this.sanitizeFootprint({
          footprint,
          fpLibraryName,
          customFootprintNames,
          footprinterStrings,
        })
        if (!uniqueFootprints.has(footprintEntry.footprintName)) {
          uniqueFootprints.set(footprintEntry.footprintName, footprintEntry)
        }
      }
    } catch (error) {
      console.warn("Failed to parse PCB for footprint extraction:", error)
    }

    this.ctx.footprintEntries = Array.from(uniqueFootprints.values())
    this.finished = true
  }

  private sanitizeFootprint({
    footprint,
    fpLibraryName,
    customFootprintNames,
    footprinterStrings,
  }: {
    footprint: Footprint
    fpLibraryName: string
    customFootprintNames: Set<string>
    footprinterStrings: Map<string, string>
  }): FootprintEntry {
    // Extract footprint name from libraryLink (e.g., "tscircuit:simple_resistor" -> "simple_resistor")
    const libraryLink = footprint.libraryLink ?? "footprint"
    const parts = libraryLink.split(":")
    const footprintName =
      (parts.length > 1 ? parts[1] : parts[0])
        ?.replace(/[\\\/]/g, "-")
        .trim() || "footprint"

    // Custom footprints are in customFootprintNames set, everything else is builtin
    const isBuiltin = !customFootprintNames.has(footprintName)

    const originalAngle =
      footprint.position instanceof At ? (footprint.position.angle ?? 0) : 0
    unrotateFootprintElements(footprint, originalAngle)

    // Reset footprint for library use
    footprint.libraryLink = footprintName
    footprint.position = At.from([0, 0, 0])
    footprint.locked = false
    footprint.placed = false

    // Set version and generator info
    footprint.version = KICAD_FP_VERSION
    footprint.generator = KICAD_FP_GENERATOR
    footprint.generatorVersion = KICAD_FP_GENERATOR_VERSION
    if (!footprint.descr) {
      footprint.descr = ""
    }
    if (!footprint.tags) {
      footprint.tags = ""
    }
    if (!footprint.embeddedFonts) {
      footprint.embeddedFonts = new EmbeddedFonts(false)
    }
    applyInferredFootprintType(footprint)
    footprint.uuid = undefined
    footprint.path = undefined
    footprint.sheetfile = undefined
    footprint.sheetname = undefined
    const defaultFont = new TextEffectsFont()
    defaultFont.size = { width: 1.27, height: 1.27 }
    defaultFont.thickness = 0.15
    const defaultEffects = new TextEffects({ font: defaultFont })

    // Calculate pad bounding box to position reference/value labels
    const fpPads = footprint.fpPads ?? []
    let minY = 0
    let maxY = 0
    for (const pad of fpPads) {
      const at = pad.at
      const size = pad.size
      if (at && size) {
        const padY = at.y ?? 0
        const angleRad = ((at.angle ?? 0) * Math.PI) / 180
        const padHeight =
          Math.abs((size.width ?? 0) * Math.sin(angleRad)) +
          Math.abs((size.height ?? 0) * Math.cos(angleRad))
        const padTop = padY - padHeight / 2
        const padBottom = padY + padHeight / 2
        minY = Math.min(minY, padTop)
        maxY = Math.max(maxY, padBottom)
      }
    }
    // Position reference above pads (negative Y is up in KiCad) with 0.5mm margin
    const refY = minY - 0.5
    // Position value below pads with 0.5mm margin
    const valY = maxY + 0.5

    // The generated Reference UUID identifies the source even when metadata
    // overrides its displayed reference text.
    const referenceUuid = footprint.properties.find(
      (property) => property.key === "Reference",
    )?.uuid?.value
    const pcbComponent = this.ctx.db.pcb_component
      .list()
      .find((pcbComponent) => {
        const sourceComponent = this.ctx.db.source_component.get(
          pcbComponent.source_component_id,
        )
        return (
          sourceComponent &&
          referenceUuid ===
            generateDeterministicUuid(
              `${getReferenceDesignator(sourceComponent)}-property-Reference`,
            )
        )
      })
    footprint.properties = [
      new Property({
        key: "Reference",
        value: "REF**",
        position: [0, refY, 0],
        layer: "F.SilkS",
        uuid: generateDeterministicUuid(`${footprintName}-property-Reference`),
        effects: defaultEffects,
      }),
      new Property({
        key: "Value",
        value: "Val**",
        position: [0, valY, 0],
        layer: "F.Fab",
        uuid: generateDeterministicUuid(`${footprintName}-property-Value`),
        effects: defaultEffects,
      }),
      new Property({
        key: "Datasheet",
        value: "",
        position: [0, 0, 0],
        layer: "F.Fab",
        hidden: true,
        uuid: generateDeterministicUuid(`${footprintName}-property-Datasheet`),
        effects: defaultEffects,
      }),
      new Property({
        key: "Description",
        value: "",
        position: [0, 0, 0],
        layer: "F.Fab",
        hidden: true,
        uuid: generateDeterministicUuid(
          `${footprintName}-property-Description`,
        ),
        effects: defaultEffects,
      }),
    ]

    const properties = footprint.properties
    applyCustomFootprintProperties({
      properties,
      metadata: pcbComponent?.metadata?.kicad_footprint,
      footprintName,
    })
    footprint.properties = properties

    // Clean up texts
    const texts = footprint.fpTexts ?? []
    for (const text of texts) {
      text.uuid = undefined
      if (text.type === "reference") {
        text.text = "REF**"
      } else if (text.type === "value" && text.text.trim().length === 0) {
        text.text = footprintName
      }
    }
    footprint.fpTexts = texts

    // Clean up pads - generate UUIDs and clear net info
    const pads = footprint.fpPads ?? []
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i]
      if (pad) {
        const padIdentity =
          pad.number === "" ? `unnumbered-${i}` : (pad.number ?? i)
        pad.uuid = generateDeterministicUuid(
          `${footprintName}-pad-${padIdentity}`,
        )
        pad.net = undefined
      }
    }
    footprint.fpPads = pads

    // Handle 3D models - update paths and collect original files
    const models = footprint.models ?? []
    const updatedModels: FootprintModel[] = []
    const modelFiles: string[] = []

    for (const model of models) {
      if (model.path) {
        const modelFilename = getBasename(model.path)
        const isRemote =
          model.path.startsWith("http://modelcdn.tscircuit.com") ||
          model.path.startsWith("https://modelcdn.tscircuit.com")
        const shapesFolder = isRemote ? "tscircuit_builtin" : fpLibraryName
        const newPath = `../../3dmodels/${shapesFolder}.3dshapes/${modelFilename}`

        const newModel = new FootprintModel(newPath)
        if (model.offset) newModel.offset = model.offset
        if (model.scale) newModel.scale = model.scale
        if (model.rotate) newModel.rotate = model.rotate

        updatedModels.push(newModel)
        // Strip query params (e.g. ?cachebust_origin= added by tscircuit) for clean download URLs
        modelFiles.push(model.path.split("?")[0] ?? model.path)
      }
    }
    // CDN fallback: if no explicit 3D model and footprint has a footprinter_string,
    // use CDN URL for the model
    if (updatedModels.length === 0) {
      const footprinterString = footprinterStrings.get(footprintName)
      if (footprinterString) {
        const cdnUrl = `${MODEL_CDN_BASE_URL}/${footprinterString}.step`
        const cdnModelFilename = getBasename(cdnUrl)
        const newPath = `../../3dmodels/tscircuit_builtin.3dshapes/${cdnModelFilename}`

        updatedModels.push(new FootprintModel(newPath))
        modelFiles.push(cdnUrl)
      }
    }

    footprint.models = updatedModels

    return {
      footprintName,
      kicadModString: footprint.getString(),
      model3dSourcePaths: modelFiles,
      isBuiltin,
    }
  }

  override getOutput(): KicadLibraryOutput {
    return this.ctx.libraryOutput!
  }
}
