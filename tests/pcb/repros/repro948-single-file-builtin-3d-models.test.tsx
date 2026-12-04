import { expect, test } from "bun:test"
import { CircuitJsonToKicadPcbConverter } from "lib"
import { Circuit } from "tscircuit"

test.failing("repro948: single-file PCB export references builtin 3D models by default", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="8mm" height="6mm" routingDisabled>
      <resistor name="R1" resistance="1k" footprint="0603" />
    </board>,
  )
  await circuit.renderUntilSettled()

  const converter = new CircuitJsonToKicadPcbConverter(circuit.getCircuitJson())
  converter.runUntilFinished()

  expect(converter.getOutputString()).toContain(
    '(model "${KIPRJMOD}/3dmodels/tscircuit_builtin.3dshapes/res0603.step"',
  )
  expect(converter.getModel3dSourcePaths()).toEqual([
    "https://modelcdn.tscircuit.com/jscad_models/res0603.step",
  ])
})
