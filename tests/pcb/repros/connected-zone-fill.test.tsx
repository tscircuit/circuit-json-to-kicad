import { expect, test } from "bun:test"
import { parseKicadPcb, type Pts, type Xy } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"
import { Circuit } from "@tscircuit/core"

const area = (pts: Pts | undefined) => {
  const points = pts!.points as Xy[]
  return Math.abs(
    points.reduce((sum, a, i) => {
      const b = points[(i + 1) % points.length]!
      return sum + a.x * b.y - b.x * a.y
    }, 0) / 2,
  )
}

for (const count of [1, 2]) {
  test(`GND fill stays connected around ${count} pad cutout(s)`, async () => {
    const circuit = new Circuit()
    circuit.add(
      <board width="12mm" height="8mm" schematicDisabled>
        {Array.from({ length: count }, (_, i) => (
          <resistor
            key={i}
            name={`R${i + 1}`}
            pcbX={i * 4 - 2}
            resistance="1k"
            footprint="0603"
            connections={{ pin1: "net.GND" }}
          />
        ))}
        <copperpour connectsTo="net.GND" layer="top" clearance="0.2mm" />
      </board>,
    )
    await circuit.renderUntilSettled()
    const converter = new CircuitJsonToKicadPcbConverter(
      circuit.getCircuitJson(),
    )
    converter.runUntilFinished()
    const { zones } = parseKicadPcb(converter.getOutputString())
    expect(zones).toHaveLength(1)
    const zone = zones[0]!
    expect(zone.netName).toBe("GND")
    expect(zone.polygons).toHaveLength(count + 1)
    // KiCad checks each filled polygon as a separate copper island.
    expect(zone.filledPolygons).toHaveLength(1)
    const [outline, ...holes] = zone.polygons
    const holeArea = holes.reduce((sum, hole) => sum + area(hole.pts), 0)
    expect(area(zone.filledPolygons[0]!.pts)).toBeCloseTo(
      area(outline!.pts) - holeArea,
      6,
    )
  })
}

test("a connected plane with two cutouts exports one continuous KiCad fill", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="20mm" height="12mm" routingDisabled>
      <hole diameter="2mm" pcbX={-4} />
      <hole diameter="2mm" pcbX={4} />
      <via pcbX={-8} pcbY={3} connectsTo="net.GND" />
      <via pcbX={8} pcbY={-3} connectsTo="net.GND" />
      <copperpour connectsTo="net.GND" layer="top" clearance="0.2mm" />
    </board>,
  )
  await circuit.renderUntilSettled()
  const converter = new CircuitJsonToKicadPcbConverter(circuit.getCircuitJson())
  converter.runUntilFinished()
  const pcb = parseKicadPcb(converter.getOutputString())
  expect(pcb.vias).toHaveLength(2)
  const zone = pcb.zones[0]!
  expect(zone.polygons.length).toBe(3)
  expect(zone.filledPolygons.length).toBe(1)

  const [outer, ...holes] = zone.polygons
  expect(area(zone.filledPolygons[0]!.pts)).toBeCloseTo(
    area(outer!.pts) - holes.reduce((sum, h) => sum + area(h.pts), 0),
    5,
  )
})
