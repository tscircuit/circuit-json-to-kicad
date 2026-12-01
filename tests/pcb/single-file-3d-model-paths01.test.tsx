import { expect, test } from "bun:test"
import { CircuitJsonToKicadPcbConverter } from "lib"
import { Circuit } from "tscircuit"

test("single-file 3D defaults preserve custom paths and builtin opt-out", async () => {
  const customPath = "${KIPRJMOD}/custom-models/resistor.step"
  const circuit = new Circuit()
  circuit.add(
    <board width="20mm" height="10mm" routingDisabled>
      <resistor name="R1" resistance="1k" footprint="0603" pcbX={-3} />
      <resistor
        name="R2"
        resistance="2k"
        footprint="0603"
        pcbX={3}
        cadModel={{ stepUrl: customPath }}
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()
  const builtinPath =
    "${KIPRJMOD}/3dmodels/tscircuit_builtin.3dshapes/res0603.step"
  const builtinSource =
    "https://modelcdn.tscircuit.com/jscad_models/res0603.step"

  for (const includeBuiltin3dModels of [undefined, false, true]) {
    const converter = new CircuitJsonToKicadPcbConverter(circuitJson, {
      includeBuiltin3dModels,
      projectName: "example",
    })
    converter.runUntilFinished()
    const footprints = converter.getOutput().footprints
    expect(footprints).toHaveLength(2)
    const builtinModels = footprints[0]!.models.map((model) => model.path)
    const customModels = footprints[1]!.models.map((model) => model.path)

    expect(builtinModels).toEqual(
      includeBuiltin3dModels === false ? [] : [builtinPath],
    )
    expect(customModels).toEqual([
      includeBuiltin3dModels === true
        ? "${KIPRJMOD}/3dmodels/example.3dshapes/resistor.step"
        : customPath,
    ])
    expect(converter.getModel3dSourcePaths()).toEqual(
      includeBuiltin3dModels === true
        ? [builtinSource, customPath]
        : includeBuiltin3dModels === false
          ? []
          : [builtinSource],
    )
  }
})
