import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson, PcbComponent } from "circuit-json"

type CircuitElement = CircuitJson[number]

type FootprintElementType =
  | "pcb_smtpad"
  | "pcb_plated_hole"
  | "pcb_hole"
  | "pcb_solder_paste"
  | "pcb_silkscreen_text"
  | "pcb_silkscreen_path"
  | "pcb_silkscreen_circle"
  | "pcb_silkscreen_rect"
  | "pcb_silkscreen_line"
  | "pcb_silkscreen_oval"
  | "pcb_fabrication_note_path"
  | "pcb_fabrication_note_rect"
  | "pcb_fabrication_note_text"
  | "pcb_note_text"
  | "pcb_note_rect"
  | "pcb_note_path"
  | "pcb_note_line"
  | "pcb_courtyard_circle"
  | "pcb_courtyard_rect"
  | "pcb_courtyard_outline"
  | "pcb_port"
  | "cad_component"

type FootprintElement = Extract<CircuitElement, { type: FootprintElementType }>

const FOOTPRINT_ELEMENT_TYPES = new Set<string>([
  "pcb_smtpad",
  "pcb_plated_hole",
  "pcb_hole",
  "pcb_solder_paste",
  "pcb_silkscreen_text",
  "pcb_silkscreen_path",
  "pcb_silkscreen_circle",
  "pcb_silkscreen_rect",
  "pcb_silkscreen_line",
  "pcb_silkscreen_oval",
  "pcb_fabrication_note_path",
  "pcb_fabrication_note_rect",
  "pcb_fabrication_note_text",
  "pcb_note_text",
  "pcb_note_rect",
  "pcb_note_path",
  "pcb_note_line",
  "pcb_courtyard_circle",
  "pcb_courtyard_rect",
  "pcb_courtyard_outline",
  "pcb_port",
  "cad_component",
])

const PLACEHOLDER_SILKSCREEN_TEXTS = new Set(["{REF}", "{VAL}", "{NAME}"])

function isFootprintElement(
  element: CircuitElement,
): element is FootprintElement {
  return FOOTPRINT_ELEMENT_TYPES.has(element.type)
}

function isPlaceholderFootprintText(element: CircuitElement): boolean {
  if (element.type !== "pcb_silkscreen_text") return false
  return PLACEHOLDER_SILKSCREEN_TEXTS.has(element.text.trim())
}

function getBareFootprintName(footprintName: string): string {
  const bare = footprintName.split(":").pop()?.trim()
  return bare || footprintName
}

function createSyntheticPcbComponent({
  pcbComponentId,
  sourceComponentId,
  bareFootprintName,
}: {
  pcbComponentId: string
  sourceComponentId: string
  bareFootprintName: string | null
}): PcbComponent {
  return {
    type: "pcb_component",
    pcb_component_id: pcbComponentId,
    source_component_id: sourceComponentId,
    center: { x: 0, y: 0 },
    width: 0,
    height: 0,
    layer: "top",
    rotation: 0,
    obstructs_within_bounds: false,
    ...(bareFootprintName
      ? {
          metadata: {
            kicad_footprint: {
              footprintName: bareFootprintName,
            },
          },
        }
      : {}),
  }
}

export function normalizeCircuitJsonForKicadMod({
  circuitJson,
  footprintName,
}: {
  circuitJson: CircuitJson
  footprintName?: string
}): CircuitJson {
  const elements = Array.isArray(circuitJson) ? circuitJson : []
  const db = cju(elements)
  const pcbComponents = db.pcb_component.list()

  if (pcbComponents.length > 1) {
    return circuitJson
  }

  const hasFootprintElements = elements.some(isFootprintElement)
  if (pcbComponents.length === 0 && !hasFootprintElements) {
    return circuitJson
  }

  const existingPcbComponent = pcbComponents[0]
  const targetPcbComponentId =
    existingPcbComponent?.pcb_component_id || "pcb_component_0"
  const targetSourceComponentId =
    existingPcbComponent?.source_component_id || "source_component_0"
  const bareFootprintName = footprintName
    ? getBareFootprintName(footprintName)
    : null

  const sourceComponents = db.source_component.list()
  const hasMatchingSourceComponent = sourceComponents.some(
    (sourceComp) => sourceComp.source_component_id === targetSourceComponentId,
  )

  const normalized: CircuitJson = []

  if (!hasMatchingSourceComponent) {
    normalized.push({
      type: "source_component",
      source_component_id: targetSourceComponentId,
      name: "REF**",
      ftype: "simple_chip",
      ...(bareFootprintName
        ? { manufacturer_part_number: bareFootprintName }
        : {}),
    })
  }

  if (!existingPcbComponent) {
    normalized.push(
      createSyntheticPcbComponent({
        pcbComponentId: targetPcbComponentId,
        sourceComponentId: targetSourceComponentId,
        bareFootprintName,
      }),
    )
  }

  for (const element of elements) {
    if (isPlaceholderFootprintText(element)) {
      continue
    }

    if (element.type === "pcb_component" && existingPcbComponent) {
      normalized.push({
        ...element,
        pcb_component_id: targetPcbComponentId,
        source_component_id: targetSourceComponentId,
      })
      continue
    }

    if (element.type === "cad_component") {
      normalized.push({
        ...element,
        pcb_component_id: targetPcbComponentId,
        source_component_id:
          element.source_component_id || targetSourceComponentId,
      })
      continue
    }

    if (isFootprintElement(element)) {
      const updated = Object.assign(structuredClone(element), {
        pcb_component_id: targetPcbComponentId,
      })
      normalized.push(updated)
      continue
    }

    normalized.push(element)
  }

  return normalized
}
