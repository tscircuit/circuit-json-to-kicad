import type {
  CircuitJson,
  PcbHole,
  PcbHoleCircularWithRectPad,
  PcbHolePillWithRectPad,
  PcbHoleRotatedPillWithRectPad,
  PcbPlatedHole,
  PcbPlatedHoleOval,
  PcbSmtPad,
  PcbSolderPaste,
} from "circuit-json"
import type { KicadPcb } from "kicadts"
import {
  Footprint,
  FootprintAttr,
  Property,
  TextEffects,
  TextEffectsFont,
} from "kicadts"
import { applyToPoint } from "transformation-matrix"
import {
  type ConverterContext,
  ConverterStage,
  type PcbNetInfo,
} from "../../types"
import { convertNpthHoles } from "./footprints-stage-converters/convertNpthHoles"
import { applyInferredFootprintType } from "./utils/applyInferredFootprintType"
import { createSmdPadFromCircuitJson } from "./utils/CreateSmdPadFromCircuitJson"
import {
  createSolderPastePadFromCircuitJson,
  getSolderPasteCenter,
} from "./utils/CreateSolderPastePadFromCircuitJson"
import { createThruHolePadFromCircuitJson } from "./utils/CreateThruHolePadFromCircuitJson"
import { generateDeterministicUuid } from "./utils/generateDeterministicUuid"
import { getSolderPasteLibraryLink } from "./utils/getSolderPasteLibraryLink"

/** A hidden footprint text property, sized like KiCad's MountingHole text. */
const createHiddenFootprintText = ({
  key,
  value,
  y,
  layer,
  uuidSeed,
}: {
  key: string
  value: string
  y: number
  layer: string
  uuidSeed: string
}) =>
  new Property({
    key,
    value,
    position: [0, y, 0],
    layer,
    uuid: generateDeterministicUuid(`${uuidSeed}-property-${key}`),
    effects: new TextEffects({
      font: Object.assign(new TextEffectsFont(), {
        size: { width: 1, height: 1 },
        thickness: 0.15,
      }),
    }),
    hidden: true,
  })

export class AddStandalonePcbElements extends ConverterStage<
  CircuitJson,
  KicadPcb
> {
  private unprocessedElements: Array<
    PcbHole | PcbPlatedHole | PcbSmtPad | PcbSolderPaste
  > = []
  private holeReferenceCount = 0
  /** References already on the board; filled when the first hole needs one. */
  private usedReferences: Set<string> | undefined
  private sourcePortNetKeys: Record<string, string[]> = Object.create(null)

  constructor(input: CircuitJson, ctx: ConverterContext) {
    super(input, ctx)
    this.unprocessedElements = [
      ...(this.ctx.db.pcb_hole.list() as PcbHole[]).filter(
        (hole) => !hole.pcb_component_id,
      ),
      ...(this.ctx.db.pcb_plated_hole.list() as PcbPlatedHole[]).filter(
        (hole) => !hole.pcb_component_id,
      ),
      ...(this.ctx.db.pcb_smtpad.list() as PcbSmtPad[]).filter(
        (pad) => !pad.pcb_component_id,
      ),
      ...(this.ctx.db.pcb_solder_paste.list() as PcbSolderPaste[]).filter(
        (paste) => !paste.pcb_component_id && !paste.pcb_smtpad_id,
      ),
    ]

    // Imported ports may have trace membership without connectivity keys.
    for (const trace of ctx.db.source_trace?.list() ?? []) {
      const keys = [
        trace.subcircuit_connectivity_map_key,
        ...(trace.connected_source_net_ids ?? []).map((id) => {
          const net = ctx.db.source_net?.get(id)
          return net?.subcircuit_connectivity_map_key || net?.source_net_id
        }),
      ].filter((key): key is string => Boolean(key))
      for (const portId of trace.connected_source_port_ids ?? []) {
        this.sourcePortNetKeys[portId] ??= []
        this.sourcePortNetKeys[portId].push(...keys)
      }
    }
  }

  private getNetInfoForStandaloneElement(
    element: PcbSmtPad | PcbPlatedHole,
  ): PcbNetInfo | undefined {
    const pcbNetMap = this.ctx.pcbNetMap
    if (!pcbNetMap) return undefined

    const elementId =
      element.type === "pcb_smtpad"
        ? element.pcb_smtpad_id
        : element.pcb_plated_hole_id
    const pcbPortId = element.pcb_port_id ?? undefined
    const pcbPort = pcbPortId ? this.ctx.db.pcb_port?.get(pcbPortId) : undefined
    const sourcePortId = pcbPort?.source_port_id
    const sourcePort = sourcePortId
      ? this.ctx.db.source_port?.get(sourcePortId)
      : undefined
    const directConnectivityKey =
      "subcircuit_connectivity_map_key" in element &&
      typeof element.subcircuit_connectivity_map_key === "string"
        ? element.subcircuit_connectivity_map_key
        : undefined

    const keys = [
      elementId,
      pcbPortId,
      sourcePortId,
      ...(sourcePortId ? (this.sourcePortNetKeys[sourcePortId] ?? []) : []),
      sourcePort?.subcircuit_connectivity_map_key,
      directConnectivityKey,
    ]
    const nets: PcbNetInfo[] = []
    for (const key of keys) {
      const net = key ? pcbNetMap.get(key) : undefined
      if (net && !nets.some((existing) => existing.id === net.id)) {
        nets.push(net)
      }
    }
    if (nets.length > 1) {
      const label = sourcePort?.name || elementId
      throw new Error(
        `Cannot export standalone ${element.type} ${label}: multiple KiCad nets (${nets.map((net) => net.name).join(", ")})`,
      )
    }
    return nets[0]
  }

  override _step(): void {
    const { kicadPcb, c2kMatPcb } = this.ctx

    if (!kicadPcb) {
      throw new Error("KicadPcb instance not initialized in context")
    }

    if (!c2kMatPcb) {
      throw new Error("PCB transformation matrix not initialized in context")
    }

    const elm = this.unprocessedElements.shift()
    if (!elm) {
      this.finished = true
      return
    }

    if (elm.type === "pcb_smtpad") {
      const pcbPad = elm
      const padCenter = this.getPcbSmtPadCenter(pcbPad)
      const footprintSeed = `standalone_smtpad:${pcbPad.pcb_smtpad_id}:${padCenter.x},${padCenter.y}`
      const kicadPos = applyToPoint(c2kMatPcb, padCenter)

      const footprint = new Footprint({
        libraryLink: this.getSmtPadLibraryLink(pcbPad),
        layer: "F.Cu",
        at: [kicadPos.x, kicadPos.y, 0],
        uuid: generateDeterministicUuid(footprintSeed),
      })

      const linkedSolderPaste = (
        this.ctx.db.pcb_solder_paste.list() as PcbSolderPaste[]
      ).filter((paste) => paste.pcb_smtpad_id === pcbPad.pcb_smtpad_id)

      footprint.fpPads = [
        createSmdPadFromCircuitJson({
          pcbPad,
          componentCenter: padCenter,
          padNumber: 1,
          componentRotation: 0,
          netInfo: this.getNetInfoForStandaloneElement(pcbPad),
          componentId: pcbPad.pcb_smtpad_id,
        }),
        ...linkedSolderPaste.map((solderPaste) =>
          createSolderPastePadFromCircuitJson({
            solderPaste,
            componentCenter: padCenter,
          }),
        ),
      ]
      applyInferredFootprintType(footprint)
      const footprints = kicadPcb.footprints
      footprints.push(footprint)
      kicadPcb.footprints = footprints
    } else if (elm.type === "pcb_solder_paste") {
      const center = getSolderPasteCenter(elm)
      const footprintSeed = `standalone_solder_paste:${elm.pcb_solder_paste_id}`
      const kicadPos = applyToPoint(c2kMatPcb, center)
      const footprint = new Footprint({
        libraryLink: getSolderPasteLibraryLink(elm),
        layer: elm.layer === "bottom" ? "B.Cu" : "F.Cu",
        at: [kicadPos.x, kicadPos.y, 0],
        uuid: generateDeterministicUuid(footprintSeed),
      })

      footprint.fpPads = [
        createSolderPastePadFromCircuitJson({
          solderPaste: elm,
          componentCenter: center,
        }),
      ]
      applyInferredFootprintType(footprint)
      const footprints = kicadPcb.footprints
      footprints.push(footprint)
      kicadPcb.footprints = footprints
    } else if (elm.type === "pcb_hole") {
      const hole = elm
      const footprintSeed = `standalone_hole:${hole.pcb_hole_id}:${hole.x},${hole.y}`
      const kicadPos = applyToPoint(c2kMatPcb, { x: hole.x, y: hole.y })
      const libraryLink = this.getHoleLibraryLink(hole)

      const footprint = new Footprint({
        libraryLink,
        layer: "F.Cu",
        at: [kicadPos.x, kicadPos.y, 0],
        uuid: generateDeterministicUuid(footprintSeed),
      })

      const ccwRotationDegrees = 0
      const npthPads = convertNpthHoles({
        pcbHoles: [hole],
        componentCenter: { x: hole.x, y: hole.y }, // Use hole center for negative offset
        componentRotation: ccwRotationDegrees,
      })

      if (npthPads.length > 0) {
        footprint.fpPads = npthPads
        this.markAsMountingHole(footprint, footprintSeed)
        const footprints = kicadPcb.footprints
        footprints.push(footprint)
        kicadPcb.footprints = footprints
      }
    } else if (elm.type === "pcb_plated_hole") {
      const hole = elm
      const footprintSeed = `standalone_plated_hole:${hole.pcb_plated_hole_id}:${hole.x},${hole.y}`
      const kicadPos = applyToPoint(c2kMatPcb, { x: hole.x, y: hole.y })
      const libraryLink = this.getPlatedHoleLibraryLink(hole)

      const footprint = new Footprint({
        libraryLink,
        layer: "F.Cu",
        at: [kicadPos.x, kicadPos.y, 0],
        uuid: generateDeterministicUuid(footprintSeed),
      })

      const pad = createThruHolePadFromCircuitJson({
        platedHole: hole,
        componentCenter: { x: hole.x, y: hole.y },
        padNumber: 1,
        componentRotation: 0,
        netInfo: this.getNetInfoForStandaloneElement(hole),
      })

      if (pad) {
        footprint.fpPads = [pad]
        applyInferredFootprintType(footprint)
        const footprints = kicadPcb.footprints
        footprints.push(footprint)
        kicadPcb.footprints = footprints
      }
    }
  }

  /**
   * The references the board's footprints were exported with. A component's
   * reference can come from its KiCad footprint metadata rather than its
   * name, so read the exported Reference properties. Component footprints are
   * added by an earlier stage, so they're all present by the first hole.
   */
  private getUsedReferences(): Set<string> {
    if (!this.usedReferences) {
      this.usedReferences = new Set(
        (this.ctx.kicadPcb?.footprints ?? []).flatMap((footprint) =>
          footprint.properties
            .filter((property) => property.key === "Reference")
            .map((property) => property.value),
        ),
      )
    }
    return this.usedReferences
  }

  /**
   * Give a standalone hole footprint what KiCad's MountingHole footprints have:
   * a reference (H1, H2, ...) and exclusion from the BOM and position files.
   * Without these, assembly tools treat the hole as a part to buy and place.
   */
  private markAsMountingHole(footprint: Footprint, seed: string): void {
    const usedReferences = this.getUsedReferences()
    let reference: string
    do {
      this.holeReferenceCount += 1
      reference = `H${this.holeReferenceCount}`
    } while (usedReferences.has(reference))
    usedReferences.add(reference)

    footprint.properties = [
      createHiddenFootprintText({
        key: "Reference",
        value: reference,
        y: -2,
        layer: "F.SilkS",
        uuidSeed: seed,
      }),
      createHiddenFootprintText({
        key: "Value",
        value: "MountingHole",
        y: 2,
        layer: "F.Fab",
        uuidSeed: seed,
      }),
    ]

    footprint.attr ??= new FootprintAttr()
    footprint.attr.excludeFromPosFiles = true
    footprint.attr.excludeFromBom = true
  }

  private getHoleLibraryLink(hole: PcbHole): string {
    const { hole_shape: shape } = hole
    if (shape === "circle") {
      return `tscircuit:hole_${shape}_holeDiameter${hole.hole_diameter}mm`
    }
    if (shape === "pill" || shape === "oval") {
      const h = hole
      return `tscircuit:hole_${shape}_holeWidth${h.hole_width}mm_holeHeight${h.hole_height}mm`
    }
    if (shape === "rotated_pill") {
      return `tscircuit:hole_${shape}_holeWidth${hole.hole_width}mm_holeHeight${hole.hole_height}mm_ccwRotation${hole.ccw_rotation}deg`
    }
    return "tscircuit:hole"
  }

  private getPlatedHoleLibraryLink(hole: PcbPlatedHole): string {
    const shape = hole.shape
    if (shape === "circle") {
      return `tscircuit:platedhole_${shape}_holeDiameter${hole.hole_diameter}mm_outerDiameter${hole.outer_diameter}mm`
    }
    if (shape === "pill" || shape === "oval") {
      const h = hole as PcbPlatedHoleOval
      return `tscircuit:platedhole_${shape}_holeWidth${h.hole_width}mm_holeHeight${h.hole_height}mm_outerWidth${h.outer_width}mm_outerHeight${h.outer_height}mm`
    }
    if (shape === "pill_hole_with_rect_pad") {
      const h = hole as PcbHolePillWithRectPad
      return `tscircuit:platedhole_${shape}_holeWidth${h.hole_width}mm_holeHeight${h.hole_height}mm_rectPadWidth${h.rect_pad_width}mm_rectPadHeight${h.rect_pad_height}mm`
    }
    if (shape === "circular_hole_with_rect_pad") {
      const h = hole as PcbHoleCircularWithRectPad & {
        rect_ccw_rotation?: number
      }
      let link = `tscircuit:platedhole_${shape}_holeDiameter${h.hole_diameter}mm_rectPadWidth${h.rect_pad_width}mm_rectPadHeight${h.rect_pad_height}mm`
      if (h.rect_ccw_rotation) {
        link += `_ccwRotation${h.rect_ccw_rotation}deg`
      }
      return link
    }
    if (shape === "rotated_pill_hole_with_rect_pad") {
      const h = hole as PcbHoleRotatedPillWithRectPad
      let link = `tscircuit:platedhole_${shape}_holeWidth${h.hole_width}mm_holeHeight${h.hole_height}mm_rectPadWidth${h.rect_pad_width}mm_rectPadHeight${h.rect_pad_height}mm`
      if (h.rect_ccw_rotation) {
        link += `_ccwRotation${h.rect_ccw_rotation}deg`
      }
      return link
    }
    return "tscircuit:platedhole"
  }

  private getPcbSmtPadCenter(pcbPad: PcbSmtPad): { x: number; y: number } {
    if ("x" in pcbPad && "y" in pcbPad) {
      return { x: pcbPad.x, y: pcbPad.y }
    }

    const points = pcbPad.points as Array<{ x: number; y: number }>
    return {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    }
  }

  private getSmtPadLibraryLink(pcbPad: PcbSmtPad): string {
    if (pcbPad.shape === "circle" && "radius" in pcbPad) {
      return `tscircuit:smtpad_circle_diameter${pcbPad.radius * 2}mm`
    }
    if (
      (pcbPad.shape === "rect" || pcbPad.shape === "rotated_rect") &&
      "width" in pcbPad &&
      "height" in pcbPad
    ) {
      return `tscircuit:smtpad_${pcbPad.shape}_width${pcbPad.width}mm_height${pcbPad.height}mm`
    }
    return "tscircuit:smtpad"
  }

  override getOutput(): KicadPcb {
    return this.ctx.kicadPcb!
  }
}
