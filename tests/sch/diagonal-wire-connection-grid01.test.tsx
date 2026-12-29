import { expect, test } from "bun:test"
import { Xy } from "kicadts"
import { CircuitJsonToKicadSchConverter } from "lib"
import { Circuit } from "tscircuit"

test("a wire doubling back keeps its end label off the first diagonal", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board routingDisabled>
      <netlabel net="SIGNAL" anchorSide="left" schX={0.35} schY={-0.1} />
    </board>,
  )
  await circuit.renderUntilSettled()
  // The label shares the first endpoint's row and lies between the two
  // endpoints in x. Flattening this diagonal would put it on the label.
  const start = { x: 0.4, y: -0.1 }
  const firstBend = { x: 0.07, y: -0.05 }
  const secondBend = { x: 0.03, y: -0.28 }
  const end = { x: 0.35, y: -0.1 }
  circuit.db.schematic_trace.insert({
    edges: [
      { from: start, to: firstBend },
      { from: firstBend, to: secondBend },
      { from: secondBend, to: end },
    ],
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
  expect(wires).toHaveLength(3)
  const [from, to] = wires[0]!.points!.points
  if (!(from instanceof Xy) || !(to instanceof Xy))
    throw new Error("Missing diagonal endpoints")
  const label = globalLabels[0]!.at!
  expect(label.y).toBe(from.y)
  expect(label.x).toBeLessThan(from.x)
  expect(label.x).toBeGreaterThan(to.x)
  expect(to.y).toBeLessThan(label.y)
  expect(wires[2]!.points!.points[1]).toMatchObject({ x: label.x, y: label.y })
})
