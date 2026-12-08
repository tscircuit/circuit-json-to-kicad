import { expect, test } from "bun:test"
import { type KicadPcb, parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"

const getPadNetName = (
  pcb: KicadPcb,
  reference: string,
  padNumber: string,
): string | undefined => {
  const footprint = pcb.footprints.find((fp) =>
    fp.properties.some(
      (prop) => prop.key === "Reference" && prop.value === reference,
    ),
  )
  return footprint?.fpPads.find((fpPad) => fpPad.number === padNumber)?.net
    ?.name
}

test("exports multi-subcircuit generated system PCBs without net conflicts", async () => {
  const mirrorCircuitJson = await Bun.file(
    "tests/assets/repro21-generated-system-automotive-mirror.circuit.json",
  ).json()
  const mirrorConverter = new CircuitJsonToKicadPcbConverter(mirrorCircuitJson)
  mirrorConverter.runUntilFinished()
  const mirrorPcb = parseKicadPcb(mirrorConverter.getOutputString())
  expect(mirrorPcb.footprints.length).toBeGreaterThan(0)
  expect(getPadNetName(mirrorPcb, "R22", "1")).toBe("V3P3")

  const motorCircuitJson = await Bun.file(
    "tests/assets/repro22-generated-system-light-motor-control.circuit.json",
  ).json()
  const motorConverter = new CircuitJsonToKicadPcbConverter(motorCircuitJson)
  motorConverter.runUntilFinished()
  const motorPcb = parseKicadPcb(motorConverter.getOutputString())
  expect(motorPcb.footprints.length).toBeGreaterThan(0)
  expect(getPadNetName(motorPcb, "U6", "1")).toBe("CAN_TXD")
  expect(getPadNetName(motorPcb, "Q5", "2")).toBe("GND")

  const audioCircuitJson = await Bun.file(
    "tests/assets/repro23-generated-system-bluetooth-audio.circuit.json",
  ).json()
  const audioConverter = new CircuitJsonToKicadPcbConverter(audioCircuitJson)
  audioConverter.runUntilFinished()
  const audioPcb = parseKicadPcb(audioConverter.getOutputString())
  expect(audioPcb.footprints.length).toBeGreaterThan(0)
  expect(getPadNetName(audioPcb, "U1", "2")).toBe("nRST")
})
