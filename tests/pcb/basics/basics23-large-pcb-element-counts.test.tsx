import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"
import { Circuit } from "tscircuit"

test("PCB export preserves vias, footprints, and standalone elements at and above the default iteration limit", async () => {
  // Build canonical templates with tscircuit so all element shapes match real output.
  const viaCircuit = new Circuit()
  viaCircuit.add(
    <board width={120} height={120}>
      <via pcbX={0} pcbY={0} outerDiameter="0.6mm" holeDiameter="0.3mm" />
    </board>,
  )
  await viaCircuit.renderUntilSettled()
  const viaJson = viaCircuit.getCircuitJson()
  const baseBoard = viaJson.find((el) => el.type === "pcb_board")!
  const templateVia = viaJson.find((el) => el.type === "pcb_via")!

  const holeCircuit = new Circuit()
  holeCircuit.add(
    <board width={120} height={120}>
      <hole pcbX={0} pcbY={0} diameter="1mm" />
    </board>,
  )
  await holeCircuit.renderUntilSettled()
  const templateHole = holeCircuit
    .getCircuitJson()
    .find((el) => el.type === "pcb_hole")!

  const fpCircuit = new Circuit()
  fpCircuit.add(
    <board width={120} height={120}>
      <resistor name="R1" resistance="1k" footprint="0402" pcbX={0} pcbY={0} />
    </board>,
  )
  await fpCircuit.renderUntilSettled()
  const fpJson = fpCircuit.getCircuitJson()
  const templateSourceComp = fpJson.find(
    (el) => el.type === "source_component",
  )!
  const templatePcbComp = fpJson.find((el) => el.type === "pcb_component")!

  for (const count of [1000, 1001]) {
    // 1. AddViasStage (>= 1000 vias)
    const manyViasJson: CircuitJson = [
      baseBoard,
      ...Array.from({ length: count }, (_, i) => ({
        ...templateVia,
        pcb_via_id: `pcb_via_${i}`,
        x: (i % 50) * 2 - 50,
        y: Math.floor(i / 50) * 2 - 20,
      })),
    ]
    const viaConverter = new CircuitJsonToKicadPcbConverter(manyViasJson)
    viaConverter.runUntilFinished()
    expect(parseKicadPcb(viaConverter.getOutputString()).vias).toHaveLength(
      count,
    )

    // 2. AddStandalonePcbElements (>= 1000 standalone holes)
    const manyHolesJson: CircuitJson = [
      baseBoard,
      ...Array.from({ length: count }, (_, i) => ({
        ...templateHole,
        pcb_hole_id: `pcb_hole_${i}`,
        x: (i % 50) * 2 - 50,
        y: Math.floor(i / 50) * 2 - 20,
      })),
    ]
    const holeConverter = new CircuitJsonToKicadPcbConverter(manyHolesJson)
    holeConverter.runUntilFinished()
    expect(
      parseKicadPcb(holeConverter.getOutputString()).footprints,
    ).toHaveLength(count)

    // 3. AddFootprintsStage (>= 1000 components)
    const manyFootprintsJson: CircuitJson = [
      baseBoard,
      ...Array.from({ length: count }, (_, i) => ({
        ...templateSourceComp,
        source_component_id: `source_component_${i}`,
        name: `R${i + 1}`,
      })),
      ...Array.from({ length: count }, (_, i) => ({
        ...templatePcbComp,
        pcb_component_id: `pcb_component_${i}`,
        source_component_id: `source_component_${i}`,
        center: {
          x: (i % 50) * 2 - 50,
          y: Math.floor(i / 50) * 2 - 20,
        },
      })),
    ]
    const fpConverter = new CircuitJsonToKicadPcbConverter(manyFootprintsJson)
    fpConverter.runUntilFinished()
    expect(
      parseKicadPcb(fpConverter.getOutputString()).footprints,
    ).toHaveLength(count)
  }
})
