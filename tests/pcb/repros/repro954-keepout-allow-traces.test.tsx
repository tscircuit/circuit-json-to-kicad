import { expect, test } from "bun:test"
import { parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"
import { Circuit } from "tscircuit"

test("KiCad keepouts honor allowTraces", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="14mm" height="10mm" routingDisabled schematicDisabled>
      <keepout shape="rect" pcbX={-3} width="3mm" height="3mm" allowTraces />
      <keepout
        shape="rect"
        pcbX={3}
        width="3mm"
        height="3mm"
        allowTraces={false}
      />
    </board>,
  )
  await circuit.renderUntilSettled()

  const circuitJson = circuit.getCircuitJson()
  const keepouts = circuitJson.filter(
    (element) => element.type === "pcb_keepout",
  )
  expect(keepouts.map((keepout) => keepout.allow_traces)).toEqual([true, false])

  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const { zones } = parseKicadPcb(converter.getOutputString())

  const otherRules = {
    footprints: "not_allowed",
    pads: "not_allowed",
    vias: "not_allowed",
    copperpour: "not_allowed",
  }
  expect(
    zones.map(({ keepout: rule }) => ({
      footprints: rule?.footprints,
      pads: rule?.pads,
      tracks: rule?.tracks,
      vias: rule?.vias,
      copperpour: rule?.copperpour,
    })),
  ).toEqual([
    { ...otherRules, tracks: "allowed" },
    { ...otherRules, tracks: "not_allowed" },
  ])
})
