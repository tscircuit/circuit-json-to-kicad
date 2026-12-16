import { expect, test } from "bun:test"
import { Circuit } from "@tscircuit/core"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"

test.failing("repeated exports keep distinct, stable footprint hole IDs", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width={12} height={8} schematicDisabled>
      <chip
        name="J1"
        footprint={
          <footprint>
            <hole pcbX={-2} pcbY={0} diameter={1} />
            <hole pcbX={2} pcbY={0} diameter={1} />
          </footprint>
        }
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const db = circuit.getCircuitJson()
  const render = () => {
    const converter = new CircuitJsonToKicadPcbConverter(db)
    converter.runUntilFinished()
    return converter.getOutputString()
  }
  const pcb = render()
  expect(pcb.match(/np_thru_hole/g)).toHaveLength(2)
  const ids = pcb.match(/\(uuid [^)]+\)/g)!
  expect(new Set(ids).size).toBe(ids.length)
  expect(render()).toBe(pcb)
})
