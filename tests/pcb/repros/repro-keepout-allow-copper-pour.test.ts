import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"

test("KiCad keepouts honor allow_copper_pour", () => {
  const circuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 14,
      height: 10,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_allow_pour",
      shape: "rect",
      center: { x: -3, y: 0 },
      width: 2,
      height: 2,
      layers: ["top"],
      allow_placements: true,
      allow_copper_pour: true,
    },
    {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_block_pour_false",
      shape: "circle",
      center: { x: 0, y: 0 },
      radius: 1,
      layers: ["top"],
      allow_copper_pour: false,
    },
    {
      type: "pcb_keepout",
      pcb_keepout_id: "keepout_block_pour_default",
      shape: "rect",
      center: { x: 3, y: 0 },
      width: 2,
      height: 2,
      layers: ["top"],
    },
  ] as unknown as CircuitJson

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const { zones } = parseKicadPcb(converter.getOutputString())

  expect(zones).toHaveLength(3)

  expect({
    footprints: zones[0]?.keepout?.footprints,
    pads: zones[0]?.keepout?.pads,
    tracks: zones[0]?.keepout?.tracks,
    vias: zones[0]?.keepout?.vias,
    copperpour: zones[0]?.keepout?.copperpour,
  }).toEqual({
    footprints: "allowed",
    pads: "allowed",
    tracks: "not_allowed",
    vias: "not_allowed",
    copperpour: "allowed",
  })

  expect({
    footprints: zones[1]?.keepout?.footprints,
    pads: zones[1]?.keepout?.pads,
    tracks: zones[1]?.keepout?.tracks,
    vias: zones[1]?.keepout?.vias,
    copperpour: zones[1]?.keepout?.copperpour,
  }).toEqual({
    footprints: "not_allowed",
    pads: "not_allowed",
    tracks: "not_allowed",
    vias: "not_allowed",
    copperpour: "not_allowed",
  })

  expect(zones[2]?.keepout?.copperpour).toBe("not_allowed")
})
