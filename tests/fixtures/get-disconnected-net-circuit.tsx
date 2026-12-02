import { Circuit } from "tscircuit"

export async function getDisconnectedNetCircuit() {
  const circuit = new Circuit()
  circuit.pcbDisabled = true
  circuit.add(
    <board routingDisabled schTraceAutoLabelEnabled schMaxTraceDistance={2}>
      <resistor name="R1" resistance="1k" schX={0} />
      <resistor name="R2" resistance="1k" schX={1.5} />
      <resistor name="R3" resistance="1k" schX={6} />
      <trace from="R1.pin2" to="R2.pin1" />
      <trace from="R2.pin1" to="net.SIGNAL" />
      <trace from="R3.pin1" to="net.SIGNAL" />
    </board>,
  )
  await circuit.renderUntilSettled()
  return circuit.getCircuitJson()
}
