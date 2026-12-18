import { expect, test } from "bun:test"
import { Xy } from "kicadts"
import { CircuitJsonToKicadSchConverter } from "lib"
import { Circuit } from "tscircuit"

test("sharing rows on a distant wire keeps a label clear of a diagonal", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board routingDisabled>
      <netlabel net="OTHER" anchorSide="left" schX={0.16} schY={-0.18} />
    </board>,
  )
  await circuit.renderUntilSettled()
  circuit.db.schematic_trace.insert({
    edges: [{ from: { x: 0, y: 0 }, to: { x: 0.36, y: -0.36 } }],
    junctions: [],
  })
  // Merging the lower step would move OTHER onto the diagonal's midpoint.
  // The upper step can still collapse even though it precedes both rows.
  const path = [
    { x: 0.8, y: 0.7 },
    { x: 0.8, y: 0.51 },
    { x: 1, y: 0.51 },
    { x: 1, y: 0.5 },
    { x: 1.2, y: 0.5 },
    { x: 1.2, y: -0.16 },
    { x: 1.4, y: -0.16 },
    { x: 1.4, y: -0.18 },
    { x: 1.6, y: -0.18 },
    { x: 1.6, y: -0.4 },
  ]
  circuit.db.schematic_trace.insert({
    edges: path.slice(1).map((to, index) => ({ from: path[index]!, to })),
    junctions: [],
  })
  const converter = new CircuitJsonToKicadSchConverter(
    circuit.getCircuitJson(),
    {
      schematicSheets: [{ circuitOrigin: { x: 127, y: 101.6 } }],
    },
  )
  converter.runUntilFinished()
  const { wires, globalLabels } = converter.getOutput()
  const [from, to] = wires[0]!.points!.points
  if (!(from instanceof Xy) || !(to instanceof Xy))
    throw new Error("Missing diagonal endpoints")
  const label = globalLabels[0]!.at!
  expect(label.x).toBeCloseTo((from.x + to.x) / 2)
  expect(label.y).toBeGreaterThan((from.y + to.y) / 2)
  expect(label.y).toBeLessThan(to.y)
  expect(wires).toHaveLength(9)
  for (const wire of wires) {
    const [a, b] = wire.points!.points
    if (!(a instanceof Xy) || !(b instanceof Xy))
      throw new Error("Missing wire endpoints")
    expect([a.x, a.y]).not.toEqual([b.x, b.y])
  }
})
