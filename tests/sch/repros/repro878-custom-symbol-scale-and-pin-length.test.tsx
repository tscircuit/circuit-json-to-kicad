import { expect, test } from "bun:test"
import { parseKicadSch, parseKicadSym, Xy } from "kicadts"
import {
  CircuitJsonToKicadLibraryConverter,
  CircuitJsonToKicadSchConverter,
  DEFAULT_SCHEMATIC_SCALE_FACTOR,
} from "lib"
import { Circuit } from "tscircuit"

const MySymbol = () => (
  <symbol name="MyPart">
    <schematicpath
      strokeWidth={0.05}
      points={[
        { x: -0.5, y: 0 },
        { x: 0.5, y: 0 },
      ]}
    />
    <port name="1" pinNumber={1} direction="right" schX={0.5} schY={0} />
  </symbol>
)

test("repro878: supports configurable schematicScaleFactor and customSymbolPinLength for custom symbols", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board width="20mm" height="10mm">
      <chip name="U1" footprint="0402" symbol={<MySymbol />} />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()

  const defaultConverter = new CircuitJsonToKicadSchConverter(circuitJson)
  defaultConverter.runUntilFinished()
  expect(defaultConverter.ctx.kicadSchematicScaleFactor).toBe(
    DEFAULT_SCHEMATIC_SCALE_FACTOR,
  )

  const scaledConverter = new CircuitJsonToKicadSchConverter(circuitJson, {
    schematicScaleFactor: 2.54,
    customSymbolPinLength: 2.54,
  })
  scaledConverter.runUntilFinished()
  const scaledSch = parseKicadSch(scaledConverter.getOutputString())
  const scaledSymbol = scaledSch.libSymbols!.symbols.find(
    (s) => s.libraryId === "Custom:MyPart",
  )!
  expect(scaledSymbol).toBeDefined()

  const polylines = scaledSymbol.subSymbols.flatMap((u) => u.polylines)
  expect(polylines.length).toBeGreaterThan(0)
  const xs = polylines.flatMap((p) =>
    (p.points?.points ?? []).map((pt: any) => pt.x as number),
  )
  expect(Math.min(...xs)).toBeCloseTo(-1.27, 4)
  expect(Math.max(...xs)).toBeCloseTo(1.27, 4)

  const pins = scaledSymbol.subSymbols.flatMap((u) => u.pins)
  expect(pins.length).toBeGreaterThanOrEqual(1)
  const pin1 = pins.find((p) => p._sxNumber?.value === "1")!
  expect(pin1).toBeDefined()
  expect(pin1.length).toBeCloseTo(2.54, 4)
  expect(pin1.at!.x).toBeCloseTo(1.27, 4)
  expect(pin1.at!.y).toBeCloseTo(0, 4)
  for (const pin of pins) {
    expect(pin.length).toBeCloseTo(2.54, 4)
  }

  // Verify CircuitJsonToKicadLibraryConverter forwards scale and pin length too
  const libConverter = new CircuitJsonToKicadLibraryConverter(circuitJson, {
    schematicScaleFactor: 2.54,
    customSymbolPinLength: 2.54,
  })
  libConverter.runUntilFinished()
  const symLib = parseKicadSym(libConverter.getSymbolLibraryString())
  const libSymbol = symLib.symbols.find((s) => s.libraryId?.includes("MyPart"))!
  expect(libSymbol).toBeDefined()
  const libPins = libSymbol.subSymbols.flatMap((u) => u.pins)
  expect(libPins.length).toBeGreaterThanOrEqual(1)
  for (const pin of libPins) {
    expect(pin.length).toBeCloseTo(2.54, 4)
  }
})

test("repro878: applies kicadSymbolMetadata to custom symbols and validates options", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board width="20mm" height="10mm">
      <chip
        name="U1"
        footprint="0402"
        symbol={<MySymbol />}
        kicadSymbolMetadata={{
          pinNames: { offset: 0.508, hide: true },
        }}
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()

  const converter = new CircuitJsonToKicadSchConverter(circuitJson, {
    schematicScaleFactor: 5.08,
    customSymbolPinLength: 1.27,
  })
  converter.runUntilFinished()
  const sch = parseKicadSch(converter.getOutputString())
  const symbol = sch.libSymbols!.symbols.find(
    (s) => s.libraryId === "Custom:MyPart",
  )!
  expect(symbol.pinNames?.offset).toBeCloseTo(0.508, 4)
  expect(symbol.pinNames?.hide).toBe(true)

  expect(
    () =>
      new CircuitJsonToKicadSchConverter(circuitJson, {
        schematicScaleFactor: 0,
      }),
  ).toThrow(RangeError)
  expect(
    () =>
      new CircuitJsonToKicadSchConverter(circuitJson, {
        schematicScaleFactor: -2,
      }),
  ).toThrow(RangeError)
  expect(
    () =>
      new CircuitJsonToKicadSchConverter(circuitJson, {
        customSymbolPinLength: -0.5,
      }),
  ).toThrow(RangeError)
})
test("configured pin length survives grid alignment on a rectangular symbol", async () => {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board width="20mm" height="10mm">
      <chip
        name="U1"
        footprint="0402"
        symbol={
          <symbol name="Box">
            <schematicrect
              schX={0}
              schY={0}
              width={1}
              height={1.2}
              isFilled={false}
              strokeWidth={0.05}
            />
            <port
              name="1"
              pinNumber={1}
              direction="right"
              schX={0.5}
              schY={0.2}
            />
            <port
              name="2"
              pinNumber={2}
              direction="left"
              schX={-0.5}
              schY={-0.2}
            />
          </symbol>
        }
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  for (const schematicScaleFactor of [15, 10, 2.54]) {
    const converter = new CircuitJsonToKicadSchConverter(
      circuit.getCircuitJson(),
      {
        schematicScaleFactor,
        customSymbolPinLength: 2.54,
      },
    )
    converter.runUntilFinished()
    const sch = parseKicadSch(converter.getOutputString())
    const box = sch.libSymbols!.symbols.find(
      (s) => s.libraryId === "Custom:Box",
    )!
    const pins = box.subSymbols.flatMap((u) => u.pins)
    expect(pins).toHaveLength(2)
    const leads = box.subSymbols.flatMap((u) => u.polylines)
    expect(leads).toHaveLength(schematicScaleFactor === 2.54 ? 0 : 2)
    for (const lead of leads) {
      const [, end] = lead.points!.points
      if (!(end instanceof Xy)) throw new Error("Expected a straight lead")
      expect(Math.abs(end.x)).toBeCloseTo(schematicScaleFactor / 2)
    }
    for (const pin of pins) {
      expect(pin.length).toBeCloseTo(2.54)
      expect(Math.abs(pin.at!.x)).toBeGreaterThanOrEqual(
        schematicScaleFactor / 2 + 2.54,
      )
    }
  }
})
