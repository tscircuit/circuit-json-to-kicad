import { expect, test } from "bun:test"
import { SymbolCircleCenter, SymbolCircleRadius } from "kicadts"
import { CircuitJsonToKicadSchConverter } from "lib"
import { Circuit } from "tscircuit"
import { readSchematicErc } from "../fixtures/read-schematic-erc"
import { takeKicadSnapshot } from "../fixtures/take-kicad-snapshot"

test("straightening one lead keeps the other pin outside its circular body", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board routingDisabled>
      <chip
        name="U1"
        noConnect={["pin1", "pin2"]}
        symbol={
          <symbol name="Round">
            <schematiccircle center={{ x: 0, y: 0 }} radius={0.5} />
            <schematicline x1={-0.9} y1={0} x2={-0.4} y2={-0.3} />
            <port
              name="1"
              pinNumber={1}
              direction="right"
              schX={0.4}
              schY={0.3}
            />
            <port
              name="2"
              pinNumber={2}
              direction="left"
              schX={-0.9}
              schY={0}
            />
          </symbol>
        }
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const converter = new CircuitJsonToKicadSchConverter(circuit.getCircuitJson())
  converter.runUntilFinished()

  const round = converter
    .getOutput()
    .libSymbols!.symbols.find((symbol) =>
      symbol.subSymbols.some((unit) => unit.circles.length > 0),
    )!
  const circle = round.subSymbols.flatMap((unit) => unit.circles)[0]!
  const center = circle
    .getChildren()
    .find((item) => item instanceof SymbolCircleCenter)!
  const radius = circle
    .getChildren()
    .find((item) => item instanceof SymbolCircleRadius)!
  const pin = round.subSymbols
    .flatMap((unit) => unit.pins)
    .find((pin) => pin.at?.angle === 180)!
  expect(pin.length!).toBeGreaterThanOrEqual(0)
  expect(
    Math.hypot(pin.at!.x - pin.length! - center.x, pin.at!.y - center.y),
  ).toBeCloseTo(radius.value, 3)
  // Two grid steps straighten the lead as far as the right pin allows.
  // A third step would put that pin inside the circle.
  const leadPin = round.subSymbols
    .flatMap((unit) => unit.pins)
    .find((pin) => pin.at?.angle === 0)!
  expect(leadPin.at!.y).toBeCloseTo(-2 * 1.27, 4)
  expect(
    (await readSchematicErc(converter.getOutputString())).filter(
      (type) => type !== "lib_symbol_issues",
    ),
  ).toEqual([])
  const snapshot = await takeKicadSnapshot({
    kicadFileContent: converter.getOutputString(),
    kicadFileType: "sch",
  })
  await expect(
    snapshot.generatedFileContent["temp_file.png"]!,
  ).toMatchPngSnapshot(import.meta.path)
}, 30_000)
