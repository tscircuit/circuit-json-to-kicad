import { expect, test } from "bun:test"
import { type KicadPcb, parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"
import { Circuit } from "tscircuit"

const getPadNet = (
  pcb: KicadPcb,
  reference: string,
  padNumber: string,
): { id: number | undefined; name: string | undefined } | undefined => {
  const footprint = pcb.footprints.find((fp) =>
    fp.properties.some(
      (prop) => prop.key === "Reference" && prop.value === reference,
    ),
  )
  const pad = footprint?.fpPads.find((fpPad) => fpPad.number === padNumber)
  return pad?.net ? { id: pad.net.id, name: pad.net.name } : undefined
}

test("unifies nets bridged across subcircuits into single KiCad nets", async () => {
  // 1. Cross-subcircuit trace bridging a port into a child named net (V3P3)
  const crossSubcircuitCircuit = new Circuit()
  crossSubcircuitCircuit.add(
    <board width="30mm" height="20mm">
      <subcircuit name="power_supply">
        <resistor name="R1" resistance="1k" footprint="0402" pcbX={-6} />
      </subcircuit>
      <subcircuit name="sensor">
        <net name="V3P3" />
        <resistor
          name="R2"
          resistance="1k"
          footprint="0402"
          pcbX={6}
          connections={{ pin1: "net.V3P3" }}
        />
      </subcircuit>
      <trace from=".power_supply > .R1 > .pin1" to=".sensor > .R2 > .pin1" />
    </board>,
  )
  await crossSubcircuitCircuit.renderUntilSettled()

  const crossConverter = new CircuitJsonToKicadPcbConverter(
    crossSubcircuitCircuit.getCircuitJson(),
  )
  crossConverter.runUntilFinished()
  const crossPcb = parseKicadPcb(crossConverter.getOutputString())

  const crossNetNames = crossPcb.nets
    .filter((net) => net.id !== 0)
    .map((net) => net.name)
  expect(crossNetNames).toEqual(["V3P3"])

  const crossR1Pad1 = getPadNet(crossPcb, "R1", "1")
  const crossR2Pad1 = getPadNet(crossPcb, "R2", "1")
  expect(crossR1Pad1?.name).toBe("V3P3")
  expect(crossR2Pad1?.name).toBe("V3P3")
  expect(crossR1Pad1?.id).toBe(crossR2Pad1?.id)
  expect(crossPcb.segments.length).toBeGreaterThan(0)
  expect(
    crossPcb.segments.every((segment) => segment.net?.id === crossR1Pad1?.id),
  ).toBe(true)

  // 2. Two sibling subcircuits defining the same net (GND) bridged by a parent trace
  const siblingGndCircuit = new Circuit()
  siblingGndCircuit.add(
    <board width="30mm" height="20mm">
      <subcircuit name="sub_a">
        <net name="GND" />
        <resistor
          name="R1"
          resistance="1k"
          footprint="0402"
          pcbX={-6}
          connections={{ pin1: "net.GND" }}
        />
      </subcircuit>
      <subcircuit name="sub_b">
        <net name="GND" />
        <resistor
          name="R2"
          resistance="1k"
          footprint="0402"
          pcbX={6}
          connections={{ pin1: "net.GND" }}
        />
      </subcircuit>
      <trace from=".sub_a > .R1 > .pin1" to=".sub_b > .R2 > .pin1" />
    </board>,
  )
  await siblingGndCircuit.renderUntilSettled()

  const siblingConverter = new CircuitJsonToKicadPcbConverter(
    siblingGndCircuit.getCircuitJson(),
  )
  siblingConverter.runUntilFinished()
  const siblingPcb = parseKicadPcb(siblingConverter.getOutputString())

  const siblingNetNames = siblingPcb.nets
    .filter((net) => net.id !== 0)
    .map((net) => net.name)
  expect(siblingNetNames).toEqual(["GND"])

  const siblingR1Pad1 = getPadNet(siblingPcb, "R1", "1")
  const siblingR2Pad1 = getPadNet(siblingPcb, "R2", "1")
  expect(siblingR1Pad1?.name).toBe("GND")
  expect(siblingR2Pad1?.name).toBe("GND")
  expect(siblingR1Pad1?.id).toBe(siblingR2Pad1?.id)
  expect(siblingPcb.segments.length).toBeGreaterThan(0)
  expect(
    siblingPcb.segments.every(
      (segment) => segment.net?.id === siblingR1Pad1?.id,
    ),
  ).toBe(true)

  // 3. Parent board net (VCC) connected to a child subcircuit port on a child net (VDD)
  const parentChildCircuit = new Circuit()
  parentChildCircuit.add(
    <board width="30mm" height="20mm">
      <net name="VCC" />
      <subcircuit name="child">
        <net name="VDD" />
        <resistor
          name="R1"
          resistance="1k"
          footprint="0402"
          pcbX={-6}
          connections={{ pin1: "net.VDD" }}
        />
      </subcircuit>
      <resistor
        name="R2"
        resistance="1k"
        footprint="0402"
        pcbX={6}
        connections={{ pin1: "net.VCC" }}
      />
      <trace from="net.VCC" to=".child > .R1 > .pin1" />
    </board>,
  )
  await parentChildCircuit.renderUntilSettled()

  const parentChildConverter = new CircuitJsonToKicadPcbConverter(
    parentChildCircuit.getCircuitJson(),
  )
  parentChildConverter.runUntilFinished()
  const parentChildPcb = parseKicadPcb(parentChildConverter.getOutputString())

  const parentChildNetNames = parentChildPcb.nets
    .filter((net) => net.id !== 0)
    .map((net) => net.name)
  expect(parentChildNetNames).toEqual(["VCC"])

  const parentChildR1Pad1 = getPadNet(parentChildPcb, "R1", "1")
  const parentChildR2Pad1 = getPadNet(parentChildPcb, "R2", "1")
  expect(parentChildR1Pad1?.name).toBe("VCC")
  expect(parentChildR2Pad1?.name).toBe("VCC")
  expect(parentChildR1Pad1?.id).toBe(parentChildR2Pad1?.id)
  expect(parentChildPcb.segments.length).toBeGreaterThan(0)
  expect(
    parentChildPcb.segments.every(
      (segment) => segment.net?.id === parentChildR1Pad1?.id,
    ),
  ).toBe(true)
})
