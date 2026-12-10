import { expect, test } from "bun:test"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"
import { AddViasStage } from "lib/pcb/stages/AddViasStage"
import { createElement } from "react"
import sharp from "sharp"
import { Circuit } from "tscircuit"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"
import { takeCircuitJsonSnapshot } from "../../fixtures/take-circuit-json-snapshot"

// A 32 x 32 grid of GND stitching vias at a 1.27 mm pitch: 1,024 vias.
const VIA_GRID_SIZE = 32
const VIA_PITCH = 1.27

test("repro41: PCB export of a board with 1,024 vias throws Max iterations reached", async () => {
  const gridCenterOffset = ((VIA_GRID_SIZE - 1) * VIA_PITCH) / 2
  const circuit = new Circuit()
  circuit.add(
    <board width="44mm" height="44mm" routingDisabled>
      <net name="GND" />
      {Array.from({ length: VIA_GRID_SIZE * VIA_GRID_SIZE }, (_, index) =>
        createElement("via", {
          key: index,
          pcbX: (index % VIA_GRID_SIZE) * VIA_PITCH - gridCenterOffset,
          pcbY:
            Math.floor(index / VIA_GRID_SIZE) * VIA_PITCH - gridCenterOffset,
          holeDiameter: "0.3mm",
          outerDiameter: "0.45mm",
          connectsTo: "net.GND",
        }),
      )}
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()
  expect(
    circuitJson.filter((element) => element.type === "pcb_via"),
  ).toHaveLength(1024)

  // AddViasStage converts one via per step, and every stage stops after
  // 1,000 steps, so the export throws before the board is written out.
  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  expect(() => converter.runUntilFinished()).toThrow("Max iterations reached")
  expect(converter.currentStage).toBeInstanceOf(AddViasStage)

  // There is no KiCad board to draw, so the KiCad half shows the error.
  const exportErrorPng = await sharp(
    Buffer.from(`
      <svg width="800" height="160">
        <rect width="100%" height="100%" fill="black"/>
        <text x="400" y="80" text-anchor="middle" fill="white" font-family="sans-serif" font-size="24">
          AddViasStage threw: Error: Max iterations reached
        </text>
        <text x="400" y="116" text-anchor="middle" fill="white" font-family="sans-serif" font-size="18">
          No KiCad board was written for the 1,024 vias above
        </text>
      </svg>
    `),
  )
    .png()
    .toBuffer()
  await expect(
    stackCircuitJsonKicadPngs(
      await takeCircuitJsonSnapshot({ circuitJson, outputType: "pcb" }),
      exportErrorPng,
    ),
  ).toMatchPngSnapshot(import.meta.path)
}, 120000)
