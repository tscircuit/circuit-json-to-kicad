import { expect, test } from "bun:test"
import { SymbolCircleCenter, SymbolCircleRadius } from "kicadts"
import { CircuitJsonToKicadSchConverter } from "lib"
import { Circuit } from "tscircuit"
import { exportNativeSchematicNets } from "../fixtures/export-native-schematic-nets"
import { readSchematicErc } from "../fixtures/read-schematic-erc"
import { takeKicadSnapshot } from "../fixtures/take-kicad-snapshot"

test("sharing bend rows keeps a neighboring pin outside its circular body", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  const busPins = Array.from({ length: 32 }, (_, index) => index + 1)
  circuit.add(
    <board routingDisabled>
      <chip
        name="U1"
        schY={2}
        schPinArrangement={{
          bottomSide: { direction: "left-to-right", pins: busPins },
        }}
      />
      <netlabel
        net="BUS"
        schY={0.2}
        anchorSide="top"
        connectsTo={busPins.map((pin) => `U1.pin${pin}`)}
      />
      <chip
        name="U2"
        schX={6}
        schY={-0.12}
        noConnect={["pin1"]}
        symbol={
          <symbol name="Round">
            <schematiccircle center={{ x: 0, y: 0 }} radius={0.5} />
            <port
              name="1"
              pinNumber={1}
              direction="right"
              schX={0.4}
              schY={0.3}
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
  // Keep the pin on the upper half of the circle, even with the nearby
  // bus wires compacted. Moving it below the center would also fit.
  expect(pin.at!.y).toBeGreaterThan(0)
  const nets = await exportNativeSchematicNets(circuit.getCircuitJson())
  expect(nets.find((net) => net.name === "BUS")?.pins).toEqual(
    busPins.map((number) => `U1.${number}`).sort(),
  )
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
