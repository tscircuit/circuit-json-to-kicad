import { expect, test } from "bun:test"
import { At, parseKicadMod, PadPrimitiveGrPoly, Xy } from "kicadts"
import { CircuitJsonToKicadLibraryConverter } from "lib/kicad-library/CircuitJsonToKicadLibraryConverter"
import { CircuitJsonToKicadModConverter } from "lib/footprint/CircuitJsonToKicadModConverter"
import { Circuit } from "tscircuit"
import motorControllerCircuitJson from "../assets/motor-controller.json"

const normalizeSignedAngle = (angle = 0) => {
  const mod = ((angle % 360) + 360) % 360
  return mod === 360 ? 0 : mod
}

const getTextAngle = (position?: At | Xy) =>
  position instanceof At ? normalizeSignedAngle(position.angle) : 0

const getHorizontalRowPadRanges = (
  pads: Array<{ at?: { x: number; y: number }; size?: { width: number } }>,
) =>
  pads
    .map((pad) => ({
      x: pad.at?.x ?? 0,
      width: pad.size?.width ?? 0,
    }))
    .sort((a, b) => a.x - b.x)

test("extracted kicad_mod footprints unrotate pads, polygon primitives, and texts from placed pcbRotation", async () => {
  // 1. 90-degree rotated TSSOP-16 must keep horizontal pads so adjacent 0.5mm-pitch pins do not short
  const tssopCircuit = new Circuit()
  tssopCircuit.add(
    <board width="30mm" height="30mm" routingDisabled>
      <chip name="U1" footprint="tssop16" pcbX={0} pcbY={0} pcbRotation={90} />
    </board>,
  )
  await tssopCircuit.renderUntilSettled()

  const tssopModConv = new CircuitJsonToKicadModConverter(
    tssopCircuit.getCircuitJson(),
  )
  tssopModConv.runUntilFinished()
  const tssopMod = parseKicadMod(tssopModConv.getOutputString())

  const leftRowPads = tssopMod.fpPads
    .filter((pad) => pad.number !== "" && (pad.at?.x ?? 0) < 0)
    .sort((a, b) => (a.at?.y ?? 0) - (b.at?.y ?? 0))
  expect(leftRowPads.length).toBe(8)
  for (const pad of leftRowPads) {
    expect(normalizeSignedAngle(pad.at?.angle)).toBe(0)
    expect(pad.size?.width).toBeCloseTo(1.45, 3)
    expect(pad.size?.height).toBeCloseTo(0.3, 3)
  }
  for (let i = 1; i < leftRowPads.length; i++) {
    const prev = leftRowPads[i - 1]!
    const curr = leftRowPads[i]!
    const prevBottom = (prev.at?.y ?? 0) + (prev.size?.height ?? 0) / 2
    const currTop = (curr.at?.y ?? 0) - (curr.size?.height ?? 0) / 2
    expect(currTop).toBeGreaterThan(prevBottom)
  }
  for (const text of tssopMod.fpTexts) {
    expect(getTextAngle(text.position)).toBe(0)
  }

  // 2. 45-degree rotated SOIC-8 (and bottom-layer 90/45-degree SOIC-8) must unrotate pads back to 0 degrees
  for (const [layer, rotation] of [
    ["top", 45],
    ["bottom", 90],
    ["bottom", 45],
  ] as const) {
    const soicCircuit = new Circuit()
    soicCircuit.add(
      <board width="20mm" height="20mm" routingDisabled>
        <chip
          name="U1"
          footprint="soic8"
          pcbX={0}
          pcbY={0}
          pcbRotation={rotation}
          layer={layer}
        />
      </board>,
    )
    await soicCircuit.renderUntilSettled()

    const soicModConv = new CircuitJsonToKicadModConverter(
      soicCircuit.getCircuitJson(),
    )
    soicModConv.runUntilFinished()
    const soicMod = parseKicadMod(soicModConv.getOutputString())

    for (const pad of soicMod.fpPads) {
      expect(normalizeSignedAngle(pad.at?.angle)).toBe(0)
      if (pad.number !== "") {
        expect(pad.size?.width).toBeCloseTo(1.0, 3)
        expect(pad.size?.height).toBeCloseTo(0.6, 3)
      }
    }
    if (layer === "top") {
      for (const text of soicMod.fpTexts) {
        expect(getTextAngle(text.position)).toBe(0)
      }
    }
  }

  // 3. Custom footprint with polygon SMT pad, oval/rect plated holes, NPTH pill, and silkscreen text
  const buildCustomCircuit = async (
    rotation: number,
    layer: "top" | "bottom" = "top",
  ) => {
    const circuit = new Circuit()
    circuit.add(
      <board width="20mm" height="20mm" routingDisabled>
        <chip
          name="J1"
          pcbX={0}
          pcbY={0}
          pcbRotation={rotation}
          layer={layer}
          footprint={
            <footprint>
              <smtpad
                shape="polygon"
                points={[
                  { x: 0, y: 0 },
                  { x: 2, y: 0 },
                  { x: 0, y: 1 },
                ]}
                portHints={["1"]}
                pcbX={0}
                pcbY={0}
              />
              <platedhole
                shape="pill"
                outerWidth={2}
                outerHeight={1}
                holeWidth={1.2}
                holeHeight={0.5}
                portHints={["2"]}
                pcbX={3}
                pcbY={0}
              />
              <platedhole
                shape="circular_hole_with_rect_pad"
                rectPadWidth={2}
                rectPadHeight={1}
                holeDiameter={0.6}
                portHints={["3"]}
                pcbX={0}
                pcbY={3}
              />
              <hole shape="pill" width={2} height={1} pcbX={-3} pcbY={0} />
              <silkscreentext text="PIN1" pcbX={0} pcbY={-2} fontSize={0.8} />
            </footprint>
          }
        />
      </board>,
    )
    await circuit.renderUntilSettled()
    const conv = new CircuitJsonToKicadModConverter(circuit.getCircuitJson())
    conv.runUntilFinished()
    return parseKicadMod(conv.getOutputString())
  }

  for (const layer of ["top", "bottom"] as const) {
    const custom0 = await buildCustomCircuit(0, layer)
    const custom90 = await buildCustomCircuit(90, layer)

    for (const pad of custom90.fpPads) {
      expect(normalizeSignedAngle(pad.at?.angle)).toBe(0)
    }
    if (layer === "top") {
      for (const text of custom90.fpTexts) {
        expect(getTextAngle(text.position)).toBe(0)
      }
    }

    const polyPad0 = custom0.fpPads.find(
      (pad) => pad.number === "1" && pad.shape === "custom",
    )!
    const polyPad90 = custom90.fpPads.find(
      (pad) => pad.number === "1" && pad.shape === "custom",
    )!
    const pts0 = (
      polyPad0.primitives?.graphics[0] as PadPrimitiveGrPoly
    ).contours[0]!.points.filter((point): point is Xy => point instanceof Xy)
    const pts90 = (
      polyPad90.primitives?.graphics[0] as PadPrimitiveGrPoly
    ).contours[0]!.points.filter((point): point is Xy => point instanceof Xy)
    expect(pts90.length).toBe(3)
    expect(pts90).toHaveLength(pts0.length)
    for (let i = 0; i < pts0.length; i++) {
      expect(pts90[i]!.x).toBeCloseTo(pts0[i]!.x, 5)
      expect(pts90[i]!.y).toBeCloseTo(pts0[i]!.y, 5)
    }
  }

  // 4. Real-world motor-controller board connectors (rotated 90/270 deg) must not short signal pads
  const libConv = new CircuitJsonToKicadLibraryConverter(
    motorControllerCircuitJson as any,
  )
  libConv.runUntilFinished()

  for (const [footprintName, expectedSignalCount] of [
    ["SM04B_SRSS_TB_LF_SN", 4],
    ["SM03B_SRSS_TB_LF_SN", 3],
    ["S4B_PH_SM4_K_TB_LF_SN", 4],
  ] as const) {
    const entry = libConv
      .getFootprints()
      .find((fp) => fp.footprintName === footprintName)!
    expect(entry).toBeDefined()
    const mod = parseKicadMod(entry.kicadModString)
    const signalPads = mod.fpPads.filter((pad) => {
      const num = Number(pad.number)
      return pad.number !== "" && num >= 1 && num <= expectedSignalCount
    })
    expect(signalPads).toHaveLength(expectedSignalCount)
    for (const pad of signalPads) {
      expect(normalizeSignedAngle(pad.at?.angle)).toBe(0)
      expect(pad.size!.width).toBeLessThan(pad.size!.height)
    }
    const ranges = getHorizontalRowPadRanges(signalPads)
    for (let i = 1; i < ranges.length; i++) {
      const prevRight = ranges[i - 1]!.x + ranges[i - 1]!.width / 2
      const currLeft = ranges[i]!.x - ranges[i]!.width / 2
      expect(currLeft).toBeGreaterThan(prevRight)
    }
    for (const text of mod.fpTexts) {
      expect(getTextAngle(text.position)).toBe(0)
    }
  }
})
