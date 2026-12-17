import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"

test("stacked blind and buried vias at the same coordinates receive distinct deterministic UUIDs", () => {
  const circuitJson: CircuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 20,
      height: 20,
      thickness: 1.6,
      num_layers: 4,
      material: "fr4",
    },
    {
      type: "source_net",
      source_net_id: "source_net_0",
      name: "GND",
      member_source_group_ids: [],
    },
    {
      type: "pcb_via",
      pcb_via_id: "pcb_via_top_inner1",
      x: 5,
      y: 2,
      outer_diameter: 0.6,
      hole_diameter: 0.3,
      layers: ["top", "inner1"],
      source_net_id: "source_net_0",
    },
    {
      type: "pcb_via",
      pcb_via_id: "pcb_via_inner1_bottom",
      x: 5,
      y: 2,
      outer_diameter: 0.6,
      hole_diameter: 0.3,
      layers: ["inner1", "bottom"],
      source_net_id: "source_net_0",
    },
  ]

  const converter1 = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter1.runUntilFinished()
  const pcb1 = converter1.getOutput()

  const converter2 = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter2.runUntilFinished()
  const pcb2 = converter2.getOutput()

  expect(pcb1.vias).toHaveLength(2)
  expect(pcb1.vias[0]!.layers?.names).toEqual(["F.Cu", "In1.Cu"])
  expect(pcb1.vias[1]!.layers?.names).toEqual(["In1.Cu", "B.Cu"])

  const uuid0 = pcb1.vias[0]!.uuid?.value
  const uuid1 = pcb1.vias[1]!.uuid?.value
  expect(uuid0).toBeTruthy()
  expect(uuid1).toBeTruthy()
  expect(uuid0).not.toBe(uuid1)

  // Must remain deterministic across repeated exports
  expect(pcb2.vias[0]!.uuid?.value).toBe(uuid0)
  expect(pcb2.vias[1]!.uuid?.value).toBe(uuid1)
})
