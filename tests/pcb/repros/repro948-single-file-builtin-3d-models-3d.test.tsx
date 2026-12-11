import { expect, test } from "bun:test"
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CircuitJsonToKicadPcbConverter } from "lib"
import sharp from "sharp"
import { Circuit } from "tscircuit"
import { takeKicadSnapshot } from "../../fixtures/take-kicad-snapshot"

test("repro948: single-file PCB builtin 3D model snapshot", async () => {
  const circuit = new Circuit()
  circuit.add(
    <board width="8mm" height="6mm" routingDisabled>
      <resistor name="R1" resistance="1k" footprint="0603" />
    </board>,
  )
  await circuit.renderUntilSettled()

  const converter = new CircuitJsonToKicadPcbConverter(circuit.getCircuitJson())
  converter.runUntilFinished()

  const projectDir = await mkdtemp(join(tmpdir(), "kicad-repro948-"))
  try {
    // A plain PCB does not bundle model files. Supply the expected asset so
    // this snapshot isolates the missing reference, rather than a missing file.
    // Fixture source: https://modelcdn.tscircuit.com/jscad_models/res0603.step
    const modelDir = join(projectDir, "3dmodels/tscircuit_builtin.3dshapes")
    await mkdir(modelDir, { recursive: true })
    await copyFile(
      join(import.meta.dir, "assets/res0603.step"),
      join(modelDir, "res0603.step"),
    )
    const pcbPath = join(projectDir, "board.kicad_pcb")
    await writeFile(pcbPath, converter.getOutputString())
    const snapshot = await takeKicadSnapshot({
      kicadFilePath: pcbPath,
      kicadFileType: "3d",
    })
    await expect(
      // Smooth raytracer antialiasing noise while retaining the component body.
      await sharp(snapshot.generatedFileContent["temp_file.png"]!)
        .flatten({ background: "#ffffff" })
        .resize(400, 300)
        .blur(1)
        .png()
        .toBuffer(),
    ).toMatchPngSnapshot(import.meta.path)
  } finally {
    await rm(projectDir, { recursive: true, force: true })
  }
}, 60_000)
