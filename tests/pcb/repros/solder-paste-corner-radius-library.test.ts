import { beforeAll, expect, test } from "bun:test"
import "bun-match-svg"
import { KicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"

const rectangle = {
  type: "pcb_solder_paste",
  shape: "rect",
  layer: "top",
  width: 2,
  height: 1.5,
  y: 0,
} as const
const apertures = [
  { ...rectangle, pcb_solder_paste_id: "sharp", x: -3 },
  { ...rectangle, pcb_solder_paste_id: "rounded", x: 0, corner_radius: 0.375 },
  { ...rectangle, pcb_solder_paste_id: "zero", x: 3, corner_radius: 0 },
]
const converter = new CircuitJsonToKicadPcbConverter(apertures)
let pcb: KicadPcb

beforeAll(async () => {
  converter.runUntilFinished()
  pcb = KicadPcb.parse(converter.getOutputString())[0] as KicadPcb
  const rows = pcb.footprints
    .map((footprint, index) => {
      const pad = footprint.fpPads[0]!
      const radius =
        (pad.roundrectRatio ?? 0) * Math.min(pad.size!.width, pad.size!.height)
      return `<g transform="translate(0 ${index * 110})"><rect x="30" y="20" width="120" height="90" rx="${radius * 60}" fill="#999"/><text x="175" y="65" font-size="16" fill="white">${footprint.libraryLink}</text></g>`
    })
    .join("")
  await expect(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="360"><rect width="100%" height="100%" fill="#111"/>${rows}</svg>`,
  ).toMatchSvgSnapshot(import.meta.path)
})

test.failing("standalone paste library names distinguish rounded and sharp geometry", () => {
  const names = pcb.footprints.map((footprint) => footprint.libraryLink)
  expect(names[1]).not.toBe(names[0])
  expect(names[2]).toBe(names[0])
  expect(pcb.footprints[1]!.fpPads[0]!.shape).toBe("roundrect")
  expect(pcb.footprints[1]!.fpPads[0]!.roundrectRatio).toBe(0.25)
})
