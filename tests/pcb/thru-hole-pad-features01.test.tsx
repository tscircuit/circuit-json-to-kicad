import { expect, test } from "bun:test"
import { CircuitJsonToKicadPcbConverter } from "lib"
import { Circuit } from "tscircuit"

test("converts plated-hole roundrect border radius, soldermask options, and polygon pad outlines to KiCad thru_hole pads", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="20mm" height="20mm" routingDisabled schematicDisabled>
      <chip
        name="J1"
        pcbRotation={30}
        footprint={
          <footprint>
            <platedhole
              shape="circular_hole_with_rect_pad"
              holeDiameter="1mm"
              rectPadWidth="2.4mm"
              rectPadHeight="2mm"
              rectBorderRadius="0.5mm"
              solderMaskMargin={0.1}
              pcbX={-4}
              pcbY={0}
              portHints={["1"]}
            />
            <platedhole
              shape="circle"
              holeDiameter="1mm"
              outerDiameter="2mm"
              coveredWithSolderMask
              pcbX={0}
              pcbY={0}
              portHints={["2"]}
            />
            <platedhole
              shape="hole_with_polygon_pad"
              holeShape="circle"
              holeDiameter="0.8mm"
              holeOffsetX={0}
              holeOffsetY={0}
              padOutline={[
                { x: -1.2, y: -1 },
                { x: 1.5, y: 0 },
                { x: -1.2, y: 1 },
              ]}
              pcbX={4}
              pcbY={0}
              portHints={["3"]}
            />
          </footprint>
        }
      />
    </board>,
  )

  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const kicadPcb = converter.getOutput()

  const footprint = kicadPcb.footprints[0]
  expect(footprint).toBeDefined()
  const pads = footprint?.fpPads ?? []
  const pad1 = pads.find((p) => p.number === "1")
  const pad2 = pads.find((p) => p.number === "2")
  const pad3 = pads.find((p) => p.number === "3")

  expect(pad1?.shape).toBe("roundrect")
  expect(pad1?.roundrectRatio).toBeCloseTo(0.25, 5)
  expect(pad1?.solderMaskMargin).toBeCloseTo(0.1, 5)
  expect(pad1?.layers?.layers).toEqual(["*.Cu", "*.Mask"])

  expect(pad2?.layers?.layers).toEqual(["*.Cu"])

  expect(pad3?.shape).toBe("custom")
  expect(pad3?.options?.anchor).toBe("circle")
  expect(pad3?.drill?.diameter).toBeCloseTo(0.8, 5)
  expect(pad3?.primitives?.graphics.length).toBeGreaterThan(0)
})
