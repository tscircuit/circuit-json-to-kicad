import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"

test("fabrication and standalone PCB note texts preserve 9-point alignment and mirroring", () => {
  const circuitJson: CircuitJson = JSON.parse(
    JSON.stringify([
      {
        type: "pcb_board",
        pcb_board_id: "board_1",
        center: { x: 0, y: 0 },
        width: 20,
        height: 20,
        thickness: 1.6,
        num_layers: 2,
        material: "fr4",
      },
      {
        type: "pcb_fabrication_note_text",
        pcb_fabrication_note_text_id: "fab_bottom_left_center",
        font: "tscircuit2024",
        font_size: 1.2,
        text: "BOT_FAB",
        layer: "bottom",
        anchor_position: { x: -2, y: 0 },
        anchor_alignment: "center_left",
      },
      {
        type: "pcb_note_text",
        pcb_note_text_id: "note_top_mirrored",
        font: "tscircuit2024",
        font_size: 1,
        text: "MIRRORED_TOP_NOTE",
        layer: "top",
        anchor_position: { x: 2, y: 4 },
        anchor_alignment: "top_center",
        is_mirrored_from_top_view: true,
      },
    ]),
  )

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const pcbString = converter.getOutputString()
  expect(pcbString).not.toContain("(justify)")

  const pcb = parseKicadPcb(pcbString)
  const bottomFab = pcb.graphicTexts.find((entry) => entry.text === "BOT_FAB")
  expect(bottomFab?.layer?.names).toEqual(["B.Fab"])
  expect(bottomFab?.effects?.justify?.horizontal).toBe("left")
  expect(bottomFab?.effects?.justify?.mirror).toBe(true)

  const mirroredTopNote = pcb.graphicTexts.find(
    (entry) => entry.text === "MIRRORED_TOP_NOTE",
  )
  expect(mirroredTopNote?.layer?.names).toEqual(["F.Fab"])
  expect(mirroredTopNote?.effects?.justify?.vertical).toBe("top")
  expect(mirroredTopNote?.effects?.justify?.mirror).toBe(true)
})
