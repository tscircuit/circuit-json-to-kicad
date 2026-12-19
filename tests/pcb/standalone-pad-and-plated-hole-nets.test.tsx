import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { KicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"
import { Circuit } from "tscircuit"

test("standalone smtpad and platedhole preserve KiCad net assignments", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="24mm" height="20mm">
      <resistor name="R1" resistance="1k" footprint="0402" pcbX={-4} pcbY={0} />
      <port name="VIN_PAD" direction="left" />
      <smtpad
        shape="rect"
        width="2mm"
        height="2mm"
        pcbX={4}
        pcbY={0}
        portHints={["VIN_PAD"]}
      />
      <port name="GND_HOLE" direction="right" />
      <platedhole
        shape="circle"
        holeDiameter="1mm"
        outerDiameter="2mm"
        pcbX={4}
        pcbY={4}
        portHints={["GND_HOLE"]}
      />
      <smtpad shape="rect" width="1.5mm" height="1.5mm" pcbX={-8} pcbY={-5} />
      <platedhole
        shape="circle"
        holeDiameter="0.8mm"
        outerDiameter="1.6mm"
        pcbX={8}
        pcbY={-5}
      />
      <trace from=".R1 > .pin1" to=".VIN_PAD" />
      <trace from=".R1 > .pin2" to=".GND_HOLE" />
      <trace from=".GND_HOLE" to="net.GND" />
      <copperpour connectsTo="net.GND" layer="bottom" />
    </board>,
  )
  await circuit.renderUntilSettled()

  const circuitJson = circuit.getCircuitJson()
  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()

  const pcb = KicadPcb.parse(converter.getOutputString())[0] as KicadPcb

  const r1Footprint = pcb.footprints.find(
    (fp) => fp.libraryLink === "tscircuit:resistor_res0402",
  )
  expect(r1Footprint).toBeDefined()
  const r1Pin1Net = r1Footprint!.fpPads.find((pad) => pad.number === "1")?.net
  const r1Pin2Net = r1Footprint!.fpPads.find((pad) => pad.number === "2")?.net
  expect(r1Pin1Net?.id).toBeGreaterThan(0)
  expect(r1Pin2Net?.name).toBe("GND")

  const connectedSmtFootprint = pcb.footprints.find(
    (fp) => fp.libraryLink === "tscircuit:smtpad_rect_width2mm_height2mm",
  )
  expect(connectedSmtFootprint).toBeDefined()
  const connectedSmtPad = connectedSmtFootprint!.fpPads.find(
    (pad) => pad.number === "1",
  )
  expect(connectedSmtPad?.net?.id).toBe(r1Pin1Net?.id)
  expect(connectedSmtPad?.net?.name).toBe(r1Pin1Net?.name)

  // Linked solder-paste aperture pads stay paste-only and netless
  const linkedPastePads = connectedSmtFootprint!.fpPads.filter(
    (pad) => pad.number === "",
  )
  for (const pastePad of linkedPastePads) {
    expect(pastePad.net).toBeUndefined()
  }

  const connectedPlatedHoleFootprint = pcb.footprints.find(
    (fp) =>
      fp.libraryLink ===
      "tscircuit:platedhole_circle_holeDiameter1mm_outerDiameter2mm",
  )
  expect(connectedPlatedHoleFootprint).toBeDefined()
  const connectedPlatedHolePad = connectedPlatedHoleFootprint!.fpPads.find(
    (pad) => pad.padType === "thru_hole",
  )
  expect(connectedPlatedHolePad?.net?.id).toBe(r1Pin2Net?.id)
  expect(connectedPlatedHolePad?.net?.name).toBe("GND")

  // Copper pour zone shares the same GND net as the standalone plated hole
  const gndZone = pcb.zones.find((zone) => zone.netName === "GND")
  expect(gndZone).toBeDefined()
  expect(gndZone?.net).toBe(connectedPlatedHolePad?.net?.id)

  // Unconnected standalone pads and plated holes stay netless
  const unconnectedSmtFootprint = pcb.footprints.find(
    (fp) => fp.libraryLink === "tscircuit:smtpad_rect_width1.5mm_height1.5mm",
  )
  expect(unconnectedSmtFootprint?.fpPads[0]?.net).toBeUndefined()

  const unconnectedPlatedHoleFootprint = pcb.footprints.find(
    (fp) =>
      fp.libraryLink ===
      "tscircuit:platedhole_circle_holeDiameter0.8mm_outerDiameter1.6mm",
  )
  expect(unconnectedPlatedHoleFootprint?.fpPads[0]?.net).toBeUndefined()
})

test("standalone smtpad and platedhole resolve nets from imported circuit JSON without connectivity keys", () => {
  const circuitJson: CircuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 20,
      height: 20,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "source_net",
      source_net_id: "source_net_gnd",
      name: "GND",
      member_source_group_ids: [],
    },
    {
      type: "source_port",
      source_port_id: "source_port_pad",
      source_component_id: "board_pinout",
      name: "TP_GND",
    },
    {
      type: "source_port",
      source_port_id: "source_port_hole",
      source_component_id: "board_pinout",
      name: "MH_GND",
    },
    {
      type: "source_trace",
      source_trace_id: "source_trace_gnd",
      connected_source_port_ids: ["source_port_pad", "source_port_hole"],
      connected_source_net_ids: ["source_net_gnd"],
    },
    {
      type: "pcb_port",
      pcb_port_id: "pcb_port_pad",
      source_port_id: "source_port_pad",
      x: -4,
      y: 0,
      layers: ["top"],
    },
    {
      type: "pcb_port",
      pcb_port_id: "pcb_port_hole",
      source_port_id: "source_port_hole",
      x: 4,
      y: 0,
      layers: ["top", "bottom"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pcb_smtpad_0",
      pcb_port_id: "pcb_port_pad",
      layer: "top",
      shape: "rect",
      x: -4,
      y: 0,
      width: 2,
      height: 2,
    },
    {
      type: "pcb_plated_hole",
      pcb_plated_hole_id: "pcb_plated_hole_0",
      pcb_port_id: "pcb_port_hole",
      shape: "circle",
      x: 4,
      y: 0,
      hole_diameter: 1,
      outer_diameter: 2,
      layers: ["top", "bottom"],
    },
  ]

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const pcb = KicadPcb.parse(converter.getOutputString())[0] as KicadPcb

  const smtPad = pcb.footprints.find((fp) =>
    fp.libraryLink?.startsWith("tscircuit:smtpad_"),
  )?.fpPads[0]
  const platedHolePad = pcb.footprints.find((fp) =>
    fp.libraryLink?.startsWith("tscircuit:platedhole_"),
  )?.fpPads[0]

  expect(smtPad?.net?.name).toBe("GND")
  expect(platedHolePad?.net?.name).toBe("GND")
  expect(smtPad?.net?.id).toBe(platedHolePad?.net?.id)
})

test("standalone smtpad and platedhole resolve nets from direct connectivity keys", () => {
  const circuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 20,
      height: 20,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "source_net",
      source_net_id: "source_net_vcc",
      name: "VCC",
      member_source_group_ids: [],
      subcircuit_connectivity_map_key: "connectivity_net_vcc",
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pcb_smtpad_vcc",
      layer: "top",
      shape: "circle",
      x: -4,
      y: 0,
      radius: 1,
      subcircuit_connectivity_map_key: "connectivity_net_vcc",
    },
    {
      type: "pcb_plated_hole",
      pcb_plated_hole_id: "pcb_plated_hole_vcc",
      shape: "circle",
      x: 4,
      y: 0,
      hole_diameter: 1,
      outer_diameter: 2,
      layers: ["top", "bottom"],
      subcircuit_connectivity_map_key: "connectivity_net_vcc",
    },
  ] as unknown as CircuitJson

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const pcb = KicadPcb.parse(converter.getOutputString())[0] as KicadPcb

  const smtPad = pcb.footprints.find((fp) =>
    fp.libraryLink?.startsWith("tscircuit:smtpad_"),
  )?.fpPads[0]
  const platedHolePad = pcb.footprints.find((fp) =>
    fp.libraryLink?.startsWith("tscircuit:platedhole_"),
  )?.fpPads[0]

  expect(smtPad?.net?.name).toBe("VCC")
  expect(platedHolePad?.net?.name).toBe("VCC")
  expect(smtPad?.net?.id).toBe(platedHolePad?.net?.id)
})

test("standalone pad connected to conflicting KiCad nets throws", () => {
  const circuitJson: CircuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 20,
      height: 20,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "source_net",
      source_net_id: "source_net_gnd",
      name: "GND",
      member_source_group_ids: [],
      subcircuit_connectivity_map_key: "net_gnd",
    },
    {
      type: "source_net",
      source_net_id: "source_net_vcc",
      name: "VCC",
      member_source_group_ids: [],
      subcircuit_connectivity_map_key: "net_vcc",
    },
    {
      type: "source_port",
      source_port_id: "source_port_pad",
      source_component_id: "board_pinout",
      name: "TP_CONFLICT",
    },
    {
      type: "source_trace",
      source_trace_id: "source_trace_gnd",
      connected_source_port_ids: ["source_port_pad"],
      connected_source_net_ids: ["source_net_gnd"],
      subcircuit_connectivity_map_key: "net_gnd",
    },
    {
      type: "source_trace",
      source_trace_id: "source_trace_vcc",
      connected_source_port_ids: ["source_port_pad"],
      connected_source_net_ids: ["source_net_vcc"],
      subcircuit_connectivity_map_key: "net_vcc",
    },
    {
      type: "pcb_port",
      pcb_port_id: "pcb_port_pad",
      source_port_id: "source_port_pad",
      x: 0,
      y: 0,
      layers: ["top"],
    },
    {
      type: "pcb_smtpad",
      pcb_smtpad_id: "pcb_smtpad_conflict",
      pcb_port_id: "pcb_port_pad",
      layer: "top",
      shape: "rect",
      x: 0,
      y: 0,
      width: 2,
      height: 2,
    },
  ]

  expect(() =>
    new CircuitJsonToKicadPcbConverter(circuitJson).runUntilFinished(),
  ).toThrow(/multiple KiCad nets \((?=.*GND)(?=.*VCC)/)
})
