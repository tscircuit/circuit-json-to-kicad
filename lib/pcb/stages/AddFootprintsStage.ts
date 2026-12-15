import type {
  CircuitJson,
  CadComponent,
  SourceComponentBase,
  PcbHole,
  PcbFabricationNotePath,
  PcbSilkscreenPath,
  PcbSolderPaste,
} from "circuit-json"
import {
  getReferenceDesignator,
  getKicadCompatibleComponentName,
} from "../../utils/getKicadCompatibleComponentName"
import type { KicadPcb } from "kicadts"
import { Footprint, FootprintModel, FootprintAttr } from "kicadts"
import {
  MODEL_CDN_BASE_URL,
  getBasename,
} from "../../kicad-library/stages/ExtractFootprintsStage"
import {
  ConverterStage,
  type ConverterContext,
  type PcbNetInfo,
} from "../../types"
import { applyToPoint } from "transformation-matrix"
import { generateDeterministicUuid } from "./utils/generateDeterministicUuid"
import { applyMetadataToFootprint } from "./utils/applyMetadataToFootprint"
import { applyInferredFootprintType } from "./utils/applyInferredFootprintType"
import { getkicadComponentProperty } from "./utils/getKicadComponentProperty"
import type { KicadFootprintMetadata } from "@tscircuit/props"
import { convertSilkscreenCircles } from "./footprints-stage-converters/convertSilkscreenCircles"
import { convertCourtyardCircles } from "./footprints-stage-converters/convertCourtyardCircles"
import { convertFabricationNoteRects } from "./footprints-stage-converters/convertFabricationNoteRects"
import { convertNoteRects } from "./footprints-stage-converters/convertNoteRects"
import { convertCourtyardRects } from "./footprints-stage-converters/convertCourtyardRects"
import { convertCourtyardOutlines } from "./footprints-stage-converters/convertCourtyardOutlines"
import { convertSilkscreenTexts } from "./footprints-stage-converters/convertSilkscreenTexts"
import { convertSilkscreenPaths } from "./footprints-stage-converters/convertSilkscreenPaths"
import { convertSilkscreenRects } from "./footprints-stage-converters/convertSilkscreenRects"
import { convertNoteTexts } from "./footprints-stage-converters/convertNoteTexts"
import { create3DModelsFromCadComponent } from "./footprints-stage-converters/create3DModelsFromCadComponent"
import { convertSmdPads } from "./footprints-stage-converters/convertSmdPads"
import { convertPlatedHoles } from "./footprints-stage-converters/convertPlatedHoles"
import { convertNpthHoles } from "./footprints-stage-converters/convertNpthHoles"
import { convertFabricationNotePaths } from "./footprints-stage-converters/convertFabricationNotePaths"
import { convertSolderPaste } from "./footprints-stage-converters/convertSolderPaste"
import { convertComponentBridgeTraces } from "./footprints-stage-converters/convertComponentBridgeTraces"
import { isFootprintBridgeTrace } from "./utils/isFootprintBridgeTrace"

/**
 * Adds footprints to the PCB from circuit JSON components
 */
export class AddFootprintsStage extends ConverterStage<CircuitJson, KicadPcb> {
  private componentsProcessed = 0
  private pcbComponents: any[] = []
  private readonly includeBuiltin3dModels: boolean
  private readonly rewriteUser3dModelPaths: boolean
  private sourcePortNetKeys: Record<string, string[]> = Object.create(null)

  private getNetInfoForPcbPort(pcbPortId?: string): PcbNetInfo | undefined {
    if (!pcbPortId) return undefined
    const pcbPort = this.ctx.db.pcb_port?.get(pcbPortId)
    if (!pcbPort) return undefined

    const sourcePortId = pcbPort.source_port_id
    if (!sourcePortId) return undefined

    const sourcePort = this.ctx.db.source_port?.get(sourcePortId)
    if (!sourcePort) return undefined

    const keys = [
      // AddNetsStage indexes every Circuit JSON element ID through the
      // connectivity map, including internally connected source ports.
      sourcePortId,
      ...(this.sourcePortNetKeys[sourcePortId] ?? []),
      sourcePort.subcircuit_connectivity_map_key,
    ]
    const nets: PcbNetInfo[] = []
    for (const key of keys) {
      const net = key ? this.ctx.pcbNetMap?.get(key) : undefined
      if (net && !nets.some((existing) => existing.id === net.id)) {
        nets.push(net)
      }
    }
    if (nets.length > 1) {
      const component = sourcePort.source_component_id
        ? this.ctx.db.source_component.get(sourcePort.source_component_id)
        : undefined
      const reference =
        component?.name ||
        sourcePort.source_component_id ||
        pcbPort.pcb_component_id
      throw new Error(
        `Cannot export ${reference} pad ${sourcePort.pin_number ?? sourcePort.name}: multiple KiCad nets (${nets.map((net) => net.name).join(", ")})`,
      )
    }
    return nets[0]
  }

  private getCadComponentForPcbComponent(
    pcbComponentId: string,
  ): CadComponent | undefined {
    const cadComponents = this.ctx.db.cad_component?.list() || []
    return cadComponents.find(
      (cad: CadComponent) => cad.pcb_component_id === pcbComponentId,
    )
  }

  constructor(
    input: CircuitJson,
    ctx: ConverterContext,
    options?: {
      includeBuiltin3dModels?: boolean
      rewriteUser3dModelPaths?: boolean
    },
  ) {
    super(input, ctx)
    // A standalone <via> gets a pcb_component that only holds its ports; its
    // source_component_id points at a source_manually_placed_via, not a
    // source_component. The via itself is exported as a KiCad (via ...), so a
    // footprint for that container would be an empty, reference-less
    // "tscircuit:Unknown" part that assembly BOMs list as a missing component.
    const manuallyPlacedViaIds = new Set(
      input
        .filter((element) => element.type === "source_manually_placed_via")
        .map(
          (element) =>
            (element as { source_manually_placed_via_id: string })
              .source_manually_placed_via_id,
        ),
    )
    this.pcbComponents = this.ctx.db.pcb_component
      .list()
      .filter(
        (component) =>
          !manuallyPlacedViaIds.has(component.source_component_id ?? ""),
      )
    this.includeBuiltin3dModels = options?.includeBuiltin3dModels ?? true
    this.rewriteUser3dModelPaths = options?.rewriteUser3dModelPaths ?? false

    // Imported ports may have trace membership without connectivity keys.
    for (const trace of ctx.db.source_trace.list()) {
      const keys = [
        trace.subcircuit_connectivity_map_key,
        ...(trace.connected_source_net_ids ?? []).map((id) => {
          const net = ctx.db.source_net.get(id)
          return net?.subcircuit_connectivity_map_key || net?.source_net_id
        }),
      ].filter((key): key is string => Boolean(key))
      for (const portId of trace.connected_source_port_ids ?? []) {
        this.sourcePortNetKeys[portId] ??= []
        this.sourcePortNetKeys[portId].push(...keys)
      }
    }
  }

  override _step(): void {
    const { kicadPcb, c2kMatPcb } = this.ctx

    if (!kicadPcb) {
      throw new Error("KicadPcb instance not initialized in context")
    }

    if (!c2kMatPcb) {
      throw new Error("PCB transformation matrix not initialized in context")
    }

    if (this.componentsProcessed >= this.pcbComponents.length) {
      this.finished = true
      return
    }

    const component = this.pcbComponents[this.componentsProcessed]

    const sourceComponent = component.source_component_id
      ? this.ctx.db.source_component.get(component.source_component_id)
      : null

    const cadComponent = this.getCadComponentForPcbComponent(
      component.pcb_component_id,
    )

    const footprintName = sourceComponent
      ? getKicadCompatibleComponentName(
          sourceComponent as SourceComponentBase,
          cadComponent,
        )
      : "Unknown"

    // PCB geometry is in right-handed board-world mm (+X right, +Y top,
    // +Z above). This point becomes KiCad’s footprint-local (0, 0).
    const footprintOrigin = component.footprint_origin ?? component.center
    const transformedPos = applyToPoint(c2kMatPcb, {
      x: footprintOrigin.x,
      y: footprintOrigin.y,
    })

    const footprintData = `footprint:${component.pcb_component_id}:${transformedPos.x},${transformedPos.y}`
    const footprint = new Footprint({
      libraryLink: `tscircuit:${footprintName}`,
      layer: component.layer === "bottom" ? "B.Cu" : "F.Cu",
      at: [transformedPos.x, transformedPos.y, component.rotation || 0],
      uuid: generateDeterministicUuid(footprintData),
    })

    // Convert texts
    const fpTexts = footprint.fpTexts

    const pcbSilkscreenTexts =
      this.ctx.db.pcb_silkscreen_text
        ?.list()
        .filter(
          (text: any) => text.pcb_component_id === component.pcb_component_id,
        ) || []

    fpTexts.push(
      ...convertSilkscreenTexts({
        silkscreenTexts: pcbSilkscreenTexts,
        componentCenter: footprintOrigin,
        componentRotation: component.rotation || 0,
        sourceComponentName: sourceComponent?.name,
      }),
    )

    const pcbNoteTexts =
      this.ctx.db.pcb_note_text
        ?.list()
        .filter(
          (text) => text.pcb_component_id === component.pcb_component_id,
        ) || []

    fpTexts.push(
      ...convertNoteTexts({
        noteTexts: pcbNoteTexts,
        componentCenter: footprintOrigin,
        componentRotation: component.rotation || 0,
      }),
    )

    footprint.fpTexts = fpTexts

    const pcbSilkscreenPaths =
      this.ctx.db.pcb_silkscreen_path
        ?.list()
        .filter(
          (path: PcbSilkscreenPath) =>
            path.pcb_component_id === component.pcb_component_id,
        ) || []

    const fpLines = footprint.fpLines ?? []
    fpLines.push(
      ...convertSilkscreenPaths(pcbSilkscreenPaths, {
        componentCenter: footprintOrigin,
        componentRotation: component.rotation || 0,
      }),
    )

    const fabricationNotePaths =
      this.ctx.db.pcb_fabrication_note_path
        ?.list()
        .filter(
          (path: PcbFabricationNotePath) =>
            path.pcb_component_id === component.pcb_component_id,
        ) || []

    fpLines.push(
      ...convertFabricationNotePaths(fabricationNotePaths, {
        componentCenter: footprintOrigin,
        componentRotation: component.rotation || 0,
      }),
    )
    footprint.fpLines = fpLines

    // Convert pads
    const fpPads = footprint.fpPads
    const getNetInfo = (pcbPortId?: string) =>
      this.getNetInfoForPcbPort(pcbPortId)

    const pcbPads =
      this.ctx.db.pcb_smtpad
        ?.list()
        .filter(
          (pad: any) => pad.pcb_component_id === component.pcb_component_id,
        ) || []

    const {
      pads: smdPads,
      nextPadNumber,
      padNumberByPortId: smdPadNumberByPortId,
    } = convertSmdPads(
      {
        pcbPads,
        componentCenter: footprintOrigin,
        componentRotation: component.rotation || 0,
        componentId: component.pcb_component_id,
        startPadNumber: 1,
        getNetInfo,
      },
      this.ctx,
    )
    fpPads.push(...smdPads)

    const pcbSolderPaste =
      this.ctx.db.pcb_solder_paste?.list().filter((paste: PcbSolderPaste) => {
        if (paste.pcb_component_id === component.pcb_component_id) {
          return true
        }
        const linkedPad = paste.pcb_smtpad_id
          ? this.ctx.db.pcb_smtpad.get(paste.pcb_smtpad_id)
          : undefined
        return (
          !paste.pcb_component_id &&
          linkedPad?.pcb_component_id === component.pcb_component_id
        )
      }) || []

    fpPads.push(
      ...convertSolderPaste({
        solderPaste: pcbSolderPaste,
        componentCenter: footprintOrigin,
        componentRotation: component.rotation || 0,
      }),
    )

    const pcbPlatedHoles =
      this.ctx.db.pcb_plated_hole
        ?.list()
        .filter(
          (hole: any) => hole.pcb_component_id === component.pcb_component_id,
        ) || []

    const { pads: thruHolePads, padNumberByPortId: thruHolePadNumberByPortId } =
      convertPlatedHoles(
        {
          platedHoles: pcbPlatedHoles,
          componentCenter: footprintOrigin,
          componentRotation: component.rotation || 0,
          componentId: component.pcb_component_id,
          startPadNumber: nextPadNumber,
          getNetInfo,
        },
        this.ctx,
      )
    fpPads.push(...thruHolePads)

    const pcbHoles =
      this.ctx.db.pcb_hole
        ?.list()
        .filter(
          (hole: PcbHole) =>
            hole.pcb_component_id === component.pcb_component_id,
        ) || []

    const npthPads = convertNpthHoles({
      pcbHoles,
      componentCenter: footprintOrigin,
      componentRotation: component.rotation || 0,
    })
    fpPads.push(...npthPads)

    footprint.fpPads = fpPads

    const componentBridgeTraces =
      this.ctx.db.pcb_trace
        ?.list()
        .filter(
          (trace) =>
            trace.pcb_component_id === component.pcb_component_id &&
            isFootprintBridgeTrace(trace, this.ctx.db),
        ) || []

    if (componentBridgeTraces.length > 0) {
      const padNumberByPortId: Record<string, string> = Object.assign(
        Object.create(null),
        smdPadNumberByPortId,
        thruHolePadNumberByPortId,
      )
      const bridgeResult = convertComponentBridgeTraces({
        bridgeTraces: componentBridgeTraces,
        componentCenter: footprintOrigin,
        componentRotation: component.rotation || 0,
        padNumberByPortId,
        fpPads,
      })
      if (bridgeResult.fpLines.length > 0) {
        fpLines.push(...bridgeResult.fpLines)
        footprint.fpLines = fpLines
      }
      if (bridgeResult.netTiePadGroups.length > 0) {
        footprint.netTiePadGroups = bridgeResult.netTiePadGroups
        footprint.attr ??= new FootprintAttr()
        footprint.attr.allowSoldermaskBridges = true
      }
    }

    // Convert circles
    const pcbSilkscreenCircles =
      this.ctx.db.pcb_silkscreen_circle
        ?.list()
        .filter(
          (circle: any) =>
            circle.pcb_component_id === component.pcb_component_id,
        ) || []

    const fpCircles = footprint.fpCircles ?? []
    fpCircles.push(
      ...convertSilkscreenCircles(pcbSilkscreenCircles, {
        componentCenter: footprintOrigin,
        componentRotation: component.rotation || 0,
      }),
    )

    const pcbCourtyardCircles =
      this.ctx.db.pcb_courtyard_circle
        ?.list()
        .filter(
          (circle) => circle.pcb_component_id === component.pcb_component_id,
        ) || []

    fpCircles.push(
      ...convertCourtyardCircles(pcbCourtyardCircles, {
        footprintOrigin,
        ccwRotationDegrees: component.rotation || 0,
      }),
    )
    footprint.fpCircles = fpCircles

    // Convert rectangles
    const pcbFabRects =
      this.ctx.db.pcb_fabrication_note_rect
        ?.list()
        .filter(
          (rect: any) => rect.pcb_component_id === component.pcb_component_id,
        ) || []

    const fpRects = footprint.fpRects ?? []
    const fabricationNoteRects = convertFabricationNoteRects(pcbFabRects, {
      footprintOrigin,
      ccwRotationDegrees: component.rotation || 0,
    })
    fpRects.push(...fabricationNoteRects.fpRects)

    const pcbNoteRects =
      this.ctx.db.pcb_note_rect
        ?.list()
        .filter(
          (rect: any) => rect.pcb_component_id === component.pcb_component_id,
        ) || []

    const noteRects = convertNoteRects(pcbNoteRects, {
      footprintOrigin,
      ccwRotationDegrees: component.rotation || 0,
    })
    fpRects.push(...noteRects.fpRects)

    const pcbCourtyardRects =
      this.ctx.db.pcb_courtyard_rect
        ?.list()
        .filter(
          (rect: any) => rect.pcb_component_id === component.pcb_component_id,
        ) || []

    const courtyardRects = convertCourtyardRects({
      courtyardRects: pcbCourtyardRects,
      componentCenter: footprintOrigin,
      componentRotation: component.rotation || 0,
    })
    fpRects.push(...courtyardRects.fpRects)
    footprint.fpRects = fpRects

    // Convert polygons
    const pcbCourtyardOutlines =
      this.ctx.db.pcb_courtyard_outline
        ?.list()
        .filter(
          (outline: any) =>
            outline.pcb_component_id === component.pcb_component_id,
        ) || []

    const fpPolys = convertCourtyardOutlines({
      courtyardOutlines: pcbCourtyardOutlines,
      componentCenter: footprintOrigin,
      componentRotation: component.rotation || 0,
    })
    fpPolys.push(
      ...fabricationNoteRects.fpPolys,
      ...noteRects.fpPolys,
      ...courtyardRects.fpPolys,
    )

    const pcbSilkscreenRects =
      this.ctx.db.pcb_silkscreen_rect
        ?.list()
        .filter(
          (rect) => rect.pcb_component_id === component.pcb_component_id,
        ) || []

    fpPolys.push(
      ...convertSilkscreenRects({
        silkscreenRects: pcbSilkscreenRects,
        componentCenter: footprintOrigin,
        componentRotation: component.rotation || 0,
      }),
    )

    if (fpPolys.length > 0) {
      footprint.fpPolys = fpPolys
    }

    // Add 3D models
    if (cadComponent) {
      // Circuit JSON position.z is relative to the PCB midplane, while KiCad
      // model offsets are relative to the surface containing the footprint.
      const pcbBoard = this.ctx.db.pcb_board?.list()[0]
      const boardThickness = pcbBoard?.thickness ?? 0
      const boardLayerZOffset =
        component.layer === "bottom"
          ? -(boardThickness / 2)
          : boardThickness / 2
      const models = create3DModelsFromCadComponent(
        cadComponent,
        footprintOrigin,
        {
          boardLayerZOffset,
          footprintRotation: component.rotation || 0,
          layer: component.layer,
        },
      )
      const KICAD_3D_BASE = "${KIPRJMOD}/3dmodels"
      if (models.length > 0) {
        if (this.rewriteUser3dModelPaths) {
          // Rewrite user model paths to ${KIPRJMOD}/... and track source URLs
          footprint.models = models.map((model) => {
            if (!model.path) return model
            const filename = getBasename(model.path)
            const isBuiltinModel =
              model.path.startsWith("http://modelcdn.tscircuit.com") ||
              model.path.startsWith("https://modelcdn.tscircuit.com")
            const folderName = isBuiltinModel
              ? "tscircuit_builtin"
              : (this.ctx.projectName ?? filename.replace(/\.[^.]+$/, ""))
            const newModel = new FootprintModel(
              `${KICAD_3D_BASE}/${folderName}.3dshapes/${filename}`,
            )
            if (model.offset) newModel.offset = model.offset
            if (model.scale) newModel.scale = model.scale
            if (model.rotate) newModel.rotate = model.rotate
            // Track original source URL for the CLI to download (strip query params)
            const sourcePath = model.path?.split("?")[0]
            if (
              sourcePath &&
              !this.ctx.pcbModel3dSourcePaths?.includes(sourcePath)
            ) {
              this.ctx.pcbModel3dSourcePaths?.push(sourcePath)
            }
            return newModel
          })
        } else {
          // Keep original paths (e.g. for kicad-library extraction flow)
          footprint.models = models
        }
      } else if (
        cadComponent.footprinter_string &&
        this.includeBuiltin3dModels
      ) {
        // Builtin CDN fallback: only when includeBuiltin3dModels is enabled
        const { footprinter_string } = cadComponent
        const modelPath = `${KICAD_3D_BASE}/tscircuit_builtin.3dshapes/${footprinter_string}.step`
        footprint.models = [new FootprintModel(modelPath)]
        // Record CDN source URL so callers can download and include the model file
        const cdnUrl = `${MODEL_CDN_BASE_URL}/${footprinter_string}.step`
        if (!this.ctx.pcbModel3dSourcePaths?.includes(cdnUrl)) {
          this.ctx.pcbModel3dSourcePaths?.push(cdnUrl)
        }
      }
    }

    // Apply kicadFootprintMetadata from circuit-json element
    const footprintMetadata = component.metadata?.kicad_footprint as
      | KicadFootprintMetadata
      | undefined

    if (sourceComponent) {
      const kicadComponentProperty = getkicadComponentProperty(sourceComponent)

      applyMetadataToFootprint({
        footprint,
        metadata: footprintMetadata,
        componentProperty: kicadComponentProperty,
      })
    }

    if (component.do_not_place) {
      footprint.attr ??= new FootprintAttr()
      footprint.attr.dnp = true
    }

    applyInferredFootprintType(footprint)

    const footprints = kicadPcb.footprints
    footprints.push(footprint)
    kicadPcb.footprints = footprints

    this.componentsProcessed++
  }

  override getOutput(): KicadPcb {
    return this.ctx.kicadPcb!
  }
}
