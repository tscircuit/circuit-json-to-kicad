import { expect, test } from "bun:test"
import { CircuitJsonToKicadSchConverter } from "lib"
import { Circuit } from "tscircuit"

test("rejects a new diagonal contact that separating the bends cannot prevent", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board routingDisabled>
      <netlabel net="OTHER" anchorSide="left" schX={0.16} schY={-0.18} />
    </board>,
  )
  await circuit.renderUntilSettled()
  // OTHER rounds onto the middle of the diagonal even with the next two
  // bends kept apart. Exporting this grid would introduce a new contact.
  const firstBend = { x: 0.36, y: -0.36 }
  const secondBend = { x: 0.8, y: -0.36 }
  circuit.db.schematic_trace.insert({
    edges: [
      { from: { x: 0, y: 0 }, to: firstBend },
      { from: firstBend, to: secondBend },
      { from: secondBend, to: { x: 0.8, y: -0.7 } },
    ],
    junctions: [],
  })
  const converter = new CircuitJsonToKicadSchConverter(
    circuit.getCircuitJson(),
    {
      schematicSheets: [{ circuitOrigin: { x: 127, y: 101.6 } }],
    },
  )
  expect(() => converter.runUntilFinished()).toThrow(
    "Grid placement would change a wire connection",
  )
})
