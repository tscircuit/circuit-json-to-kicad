import { expect, test } from "bun:test"
import type {
  AnyCircuitElement,
  CircuitJson,
  SchematicComponent,
  SchematicNetLabel,
} from "circuit-json"
import { parseKicadSch } from "kicadts"
import { CircuitJsonToKicadSchConverter } from "lib/schematic/CircuitJsonToKicadSchConverter"

const KICAD_SCHEMATIC_SCALE = 15

type SchematicComponentWithDoNotPlace = SchematicComponent & {
  do_not_place?: boolean
}

type SchematicNetLabelWithFontSize = SchematicNetLabel & {
  font_size?: number
}

test("exports do_not_place from schematic_component and pcb_component as KiCad symbol dnp", () => {
  const schR1: SchematicComponentWithDoNotPlace = {
    type: "schematic_component",
    schematic_component_id: "sch_r1",
    source_component_id: "src_r1",
    center: { x: 0, y: 0 },
    size: { width: 1, height: 0.5 },
    is_box_with_pins: false,
    do_not_place: true,
  }
  const schR3: SchematicComponentWithDoNotPlace = {
    type: "schematic_component",
    schematic_component_id: "sch_r3",
    source_component_id: "src_r3",
    center: { x: 8, y: 0 },
    size: { width: 1, height: 0.5 },
    is_box_with_pins: false,
    do_not_place: false,
  }

  const circuitJson: CircuitJson = [
    {
      type: "source_component",
      source_component_id: "src_r1",
      name: "R1",
      ftype: "simple_resistor",
      resistance: 1000,
    },
    schR1,
    {
      type: "source_component",
      source_component_id: "src_r2",
      name: "R2",
      ftype: "simple_resistor",
      resistance: 2000,
    },
    {
      type: "schematic_component",
      schematic_component_id: "sch_r2",
      source_component_id: "src_r2",
      center: { x: 4, y: 0 },
      size: { width: 1, height: 0.5 },
      is_box_with_pins: false,
    },
    {
      type: "pcb_component",
      pcb_component_id: "pcb_r2",
      source_component_id: "src_r2",
      center: { x: 0, y: 0 },
      layer: "top",
      rotation: 0,
      width: 1,
      height: 0.5,
      do_not_place: true,
      obstructs_within_bounds: true,
    },
    {
      type: "source_component",
      source_component_id: "src_r3",
      name: "R3",
      ftype: "simple_resistor",
      resistance: 3000,
    },
    schR3,
    {
      type: "pcb_component",
      pcb_component_id: "pcb_r3",
      source_component_id: "src_r3",
      center: { x: 2, y: 0 },
      layer: "top",
      rotation: 0,
      width: 1,
      height: 0.5,
      do_not_place: true,
      obstructs_within_bounds: true,
    },
    {
      type: "source_component",
      source_component_id: "src_r4",
      name: "R4",
      ftype: "simple_resistor",
      resistance: 4000,
    },
    {
      type: "schematic_component",
      schematic_component_id: "sch_r4",
      source_component_id: "src_r4",
      center: { x: 12, y: 0 },
      size: { width: 1, height: 0.5 },
      is_box_with_pins: false,
    },
  ]

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()

  const parsed = parseKicadSch(converter.getOutputString())
  const dnpByRef: Record<string, boolean | undefined> = {}
  for (const symbol of parsed.symbols) {
    const refProp = symbol.properties.find((prop) => prop.key === "Reference")
    if (refProp) {
      dnpByRef[refProp.value] = symbol.dnp
    }
  }

  expect(dnpByRef.R1).toBe(true)
  expect(dnpByRef.R2).toBe(true)
  expect(dnpByRef.R3).toBe(false)
  expect(dnpByRef.R4).toBe(false)
})

test("exports schematic_net_label font_size in KiCad cap-height millimeters and defaults to 1.27mm", () => {
  const toCircuitJsonFontSize = (kicadCapHeightMm: number) =>
    (kicadCapHeightMm * 4) / 3 / KICAD_SCHEMATIC_SCALE

  const lblLarge: SchematicNetLabelWithFontSize = {
    type: "schematic_net_label",
    schematic_net_label_id: "lbl_large",
    source_net_id: "net_large",
    center: { x: 0, y: 0 },
    anchor_position: { x: 0, y: 0 },
    anchor_side: "left",
    text: "USB_DP",
    font_size: toCircuitJsonFontSize(2.54),
  }
  const lblSmall: SchematicNetLabelWithFontSize = {
    type: "schematic_net_label",
    schematic_net_label_id: "lbl_small",
    source_net_id: "net_small",
    center: { x: 0, y: 2 },
    anchor_position: { x: 0, y: 2 },
    anchor_side: "right",
    text: "USB_DM",
    font_size: toCircuitJsonFontSize(0.889),
  }
  const lblInvalid: SchematicNetLabelWithFontSize = {
    type: "schematic_net_label",
    schematic_net_label_id: "lbl_invalid",
    source_net_id: "net_invalid",
    center: { x: 0, y: 6 },
    anchor_position: { x: 0, y: 6 },
    anchor_side: "left",
    text: "BAD_SIZE",
    font_size: Number.NaN,
  }
  const lblZero: SchematicNetLabelWithFontSize = {
    type: "schematic_net_label",
    schematic_net_label_id: "lbl_zero",
    source_net_id: "net_zero",
    center: { x: 0, y: 8 },
    anchor_position: { x: 0, y: 8 },
    anchor_side: "left",
    text: "ZERO_SIZE",
    font_size: 0,
  }
  const lblVcc: SchematicNetLabelWithFontSize = {
    type: "schematic_net_label",
    schematic_net_label_id: "lbl_vcc",
    source_net_id: "net_vcc",
    center: { x: 4, y: 0 },
    anchor_position: { x: 4, y: 0 },
    anchor_side: "bottom",
    text: "VCC_3V3",
    symbol_name: "vcc_up",
    font_size: toCircuitJsonFontSize(1.524),
  }

  const circuitJson: AnyCircuitElement[] = [
    {
      type: "source_net",
      source_net_id: "net_large",
      name: "USB_DP",
      member_source_group_ids: [],
    },
    {
      type: "source_net",
      source_net_id: "net_small",
      name: "USB_DM",
      member_source_group_ids: [],
    },
    {
      type: "source_net",
      source_net_id: "net_default",
      name: "RESET",
      member_source_group_ids: [],
    },
    {
      type: "source_net",
      source_net_id: "net_invalid",
      name: "BAD_SIZE",
      member_source_group_ids: [],
    },
    {
      type: "source_net",
      source_net_id: "net_zero",
      name: "ZERO_SIZE",
      member_source_group_ids: [],
    },
    {
      type: "source_net",
      source_net_id: "net_vcc",
      name: "VCC_3V3",
      member_source_group_ids: [],
    },
    lblLarge,
    lblSmall,
    {
      type: "schematic_net_label",
      schematic_net_label_id: "lbl_default",
      source_net_id: "net_default",
      center: { x: 0, y: 4 },
      anchor_position: { x: 0, y: 4 },
      anchor_side: "left",
      text: "RESET",
    },
    lblInvalid,
    lblZero,
    lblVcc,
  ]

  const converter = new CircuitJsonToKicadSchConverter(circuitJson)
  converter.runUntilFinished()

  const parsed = parseKicadSch(converter.getOutputString())

  const labelByName = new Map(
    parsed.globalLabels.map((label) => [label.value, label]),
  )

  expect(labelByName.get("USB_DP")?.effects?.font?.size).toEqual({
    height: 2.54,
    width: 2.54,
  })
  expect(labelByName.get("USB_DM")?.effects?.font?.size).toEqual({
    height: 0.889,
    width: 0.889,
  })
  expect(labelByName.get("RESET")?.effects?.font?.size).toEqual({
    height: 1.27,
    width: 1.27,
  })
  expect(labelByName.get("BAD_SIZE")?.effects?.font?.size).toEqual({
    height: 1.27,
    width: 1.27,
  })
  expect(labelByName.get("ZERO_SIZE")?.effects?.font?.size).toEqual({
    height: 1.27,
    width: 1.27,
  })

  const vccSymbol = parsed.symbols.find((symbol) =>
    symbol.properties.some(
      (prop) => prop.key === "Value" && prop.value === "VCC_3V3",
    ),
  )
  const vccValueProp = vccSymbol?.properties.find(
    (prop) => prop.key === "Value",
  )
  expect(vccValueProp?.effects?.font?.size).toEqual({
    height: 1.524,
    width: 1.524,
  })
})
