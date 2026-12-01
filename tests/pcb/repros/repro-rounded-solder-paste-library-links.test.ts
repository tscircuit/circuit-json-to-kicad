import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { KicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"

const PASTE_CORNER_RADIUS = 0.28

// tscircuit/core#4800: a rounded paste aperture and a sharp one of the same
// size are different stencil openings, so they need different footprints.
// corner_radius on paste comes from circuit-json 0.0.565, newer than the types
// this repo builds against, so the aperture is declared outside the typed list.
const roundedPaste = {
  type: "pcb_solder_paste",
  shape: "rect",
  pcb_solder_paste_id: "paste_rounded",
  layer: "top",
  x: 2,
  y: 0,
  width: 1.4,
  height: 1.05,
  corner_radius: PASTE_CORNER_RADIUS,
} as const

test("repro: rounded solder paste gets its own footprint name", () => {
  const circuitJson: CircuitJson = [
    {
      type: "pcb_solder_paste",
      shape: "rect",
      pcb_solder_paste_id: "paste_sharp",
      layer: "top",
      x: -2,
      y: 0,
      width: 1.4,
      height: 1.05,
    },
    roundedPaste,
  ]

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const pcb = KicadPcb.parse(converter.getOutputString())[0] as KicadPcb

  expect(
    pcb.footprints.map((footprint) => ({
      libraryLink: footprint.libraryLink,
      padShape: footprint.fpPads[0]?.shape,
      roundrectRatio: footprint.fpPads[0]?.roundrectRatio,
    })),
  ).toMatchInlineSnapshot(`
    [
      {
        "libraryLink": "tscircuit:solderpaste_top_rect_width1.4mm_height1.05mm",
        "padShape": "rect",
        "roundrectRatio": undefined,
      },
      {
        "libraryLink": "tscircuit:solderpaste_top_rect_width1.4mm_height1.05mm_cornerRadius0.28mm",
        "padShape": "roundrect",
        "roundrectRatio": 0.26666666666666666,
      },
    ]
  `)
})
