import { expect, test } from "bun:test"
import { CircuitJsonToKicadSchConverter } from "lib"
import { parseKicadSch } from "kicadts"
import { Circuit } from "tscircuit"

test("internally connected pads share the matching button terminal", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board routingDisabled>
      <pushbutton
        name="SW1"
        footprint="pushbutton"
        internallyConnectedPins={[
          [1, 2],
          [3, 4],
        ]}
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const converter = new CircuitJsonToKicadSchConverter(circuit.getCircuitJson())
  converter.runUntilFinished()
  const pins =
    parseKicadSch(converter.getOutputString())
      .libSymbols?.symbols.flatMap((symbol) => symbol.subSymbols)
      .flatMap((symbol) => symbol.pins) ?? []
  const positions = new Map(pins.map((pin) => [pin.numberString, pin.at]))
  expect(pins).toHaveLength(4)
  expect([...positions.keys()].sort()).toEqual(["1", "2", "3", "4"])
  expect(positions.get("1")).toEqual(positions.get("2"))
  expect(positions.get("3")).toEqual(positions.get("4"))
  expect(positions.get("1")?.x).toBeLessThan(0)
  expect(positions.get("3")?.x).toBeGreaterThan(0)
  expect(pins.filter((pin) => !pin.hidden)).toHaveLength(2)
})
