import { expect, test } from "bun:test"
import { Circuit } from "tscircuit"
import { exportNativeSchematicNets } from "../../fixtures/export-native-schematic-nets"

// Core anchors this GND rail symbol partway along the C1-R4 wire. KiCad only
// connects a symbol pin at a wire endpoint, so the wire must be split there.
test("a power symbol anchored mid-wire joins that wire's net", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="20mm" height="15mm" routingDisabled>
      <capacitor
        name="C1"
        capacitance="10uF"
        footprint="0805"
        schX={-6}
        schRotation={90}
      />
      <resistor
        name="R4"
        resistance="5.1k"
        footprint="0402"
        schX={-7}
        schY={2}
      />
      <trace from="C1.pin2" to="net.GND" />
      <trace from="R4.pin2" to="net.GND" />
      <trace from="C1.pin2" to="R4.pin2" />
    </board>,
  )
  await circuit.renderUntilSettled()

  const nets = await exportNativeSchematicNets(circuit.getCircuitJson())

  expect(nets.find((net) => net.name === "GND")?.pins).toEqual(["C1.2", "R4.2"])
}, 120_000)
