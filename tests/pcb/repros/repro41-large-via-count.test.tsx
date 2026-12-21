import { expect, test } from "bun:test"
import { parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"
import { createElement } from "react"
import { Circuit } from "tscircuit"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"
import { takeCircuitJsonSnapshot } from "../../fixtures/take-circuit-json-snapshot"
import { takeKicadSnapshot } from "../../fixtures/take-kicad-snapshot"

// A 32 x 32 grid of GND stitching vias at a 1.27 mm pitch: 1,024 vias.
const VIA_GRID_SIZE = 32
const VIA_PITCH = 1.27

test("repro41: PCB export of a board with 1,024 vias writes every via", async () => {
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
  const pcbVias = circuitJson.filter((element) => element.type === "pcb_via")
  expect(pcbVias).toHaveLength(1024)

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const output = converter.getOutputString()
  expect(parseKicadPcb(output).vias).toHaveLength(1024)

  const kicadSnapshot = await takeKicadSnapshot({
    kicadFileContent: output,
    kicadFileType: "pcb",
    pcbDrillHoleColor: "white",
  })
  expect(kicadSnapshot.exitCode).toBe(0)
  await expect(
    stackCircuitJsonKicadPngs(
      await takeCircuitJsonSnapshot({ circuitJson, outputType: "pcb" }),
      kicadSnapshot.generatedFileContent["temp_file.png"]!,
    ),
  ).toMatchPngSnapshot(import.meta.path)
}, 120000)
