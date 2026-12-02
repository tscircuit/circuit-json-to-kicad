import { expect, test } from "bun:test"
import { CircuitJsonToKicadPcbConverter } from "lib"
import { Circuit } from "tscircuit"

test.failing("builtin references and user model path rewriting are independent", async () => {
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
    for (const rewriteUserModelPaths of [undefined, false, true]) {
      const options = {
        includeBuiltin3dModels,
        rewriteUserModelPaths,
        projectName: "example",
      }
      const converter = new CircuitJsonToKicadPcbConverter(circuitJson, options)
      converter.runUntilFinished()
      const footprints = converter.getOutput().footprints
      expect(footprints).toHaveLength(2)
      expect(footprints[0]!.models.map((model) => model.path)).toEqual(
        includeBuiltin3dModels === false ? [] : [builtinPath],
      )
      expect(footprints[1]!.models.map((model) => model.path)).toEqual([
        rewriteUserModelPaths === true
          ? "${KIPRJMOD}/3dmodels/example.3dshapes/resistor.step"
          : customPath,
      ])
      expect(converter.getModel3dSourcePaths()).toEqual([
        ...(includeBuiltin3dModels === false ? [] : [builtinSource]),
        ...(rewriteUserModelPaths === true ? [customPath] : []),
      ])
    }
  }

  const defaultConverter = new CircuitJsonToKicadPcbConverter(circuitJson)
  defaultConverter.runUntilFinished()
  const explicitConverter = new CircuitJsonToKicadPcbConverter(circuitJson, {
    includeBuiltin3dModels: true,
  })
  explicitConverter.runUntilFinished()
  const namedConverter = new CircuitJsonToKicadPcbConverter(circuitJson, {
    projectName: "example",
  })
  namedConverter.runUntilFinished()
  expect(explicitConverter.getOutputString()).toBe(
    defaultConverter.getOutputString(),
  )
  expect(namedConverter.getOutputString()).toBe(
    defaultConverter.getOutputString(),
  )
})
