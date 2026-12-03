import type { CircuitJson } from "circuit-json"
import { ConverterStage, type ConverterContext } from "../types"
import { KicadPcb } from "kicadts"
import { cju } from "@tscircuit/circuit-json-util"
import { compose, translate, scale } from "transformation-matrix"
import { AddCopperPoursStage } from "./stages/AddCopperPoursStage"
import { AddKeepoutsStage } from "./stages/AddKeepoutsStage"
import { InitializePcbStage } from "./stages/InitializePcbStage"
import { AddNetsStage } from "./stages/AddNetsStage"
import { AddFootprintsStage } from "./stages/AddFootprintsStage"
import { AddTracesStage } from "./stages/AddTracesStage"
import { AddViasStage } from "./stages/AddViasStage"
import { AddStandalonePcbElements } from "./stages/AddStandalonePcbElements"
import { AddGraphicsStage } from "./stages/AddGraphicsStage"

export interface CircuitJsonToKicadPcbOptions {
  /**
   * Include builtin 3D model references. Defaults to true; files are not bundled.
   */
  includeBuiltin3dModels?: boolean
  /**
   * Rewrite user model paths and collect their sources for packaging.
   * Defaults to false; callers must supply the referenced files.
   */
  rewriteUserModelPaths?: boolean
  /**
   * Project name used as the .3dshapes folder for user-provided models.
   * e.g. "index" → "3dmodels/index.3dshapes/{filename}"
   */
  projectName?: string
  /**
   * Stroke width in millimetres for generated Edge.Cuts graphics.
   * Defaults to 0.1 mm when the source format does not provide one.
   */
  edgeCutsWidth?: number
}

export class CircuitJsonToKicadPcbConverter {
  ctx: ConverterContext

  pipeline: ConverterStage<CircuitJson, KicadPcb>[]
  currentStageIndex = 0

  finished = false

  get currentStage() {
    return this.pipeline[this.currentStageIndex]
  }

  constructor(
    circuitJson: CircuitJson,
    options?: CircuitJsonToKicadPcbOptions,
  ) {
    // PCB scale factor and center point
    // PCBs typically use mm units and different scaling than schematics
    const CIRCUIT_JSON_TO_MM_SCALE = 1 // Circuit JSON uses mm, KiCad PCB uses mm
    const KICAD_PCB_CENTER_X = 100 // mm
    const KICAD_PCB_CENTER_Y = 100 // mm

    this.ctx = {
      db: cju(circuitJson),
      circuitJson,
      kicadPcb: new KicadPcb({
        generator: "circuit-json-to-kicad",
        generatorVersion: "0.0.1",
      }),
      c2kMatPcb: compose(
        translate(KICAD_PCB_CENTER_X, KICAD_PCB_CENTER_Y),
        scale(CIRCUIT_JSON_TO_MM_SCALE, -CIRCUIT_JSON_TO_MM_SCALE),
      ),
      projectName: options?.projectName,
      edgeCutsWidth: options?.edgeCutsWidth,
      pcbModel3dSourcePaths: [],
    }

    this.pipeline = [
      new InitializePcbStage(circuitJson, this.ctx),
      new AddNetsStage(circuitJson, this.ctx),
      new AddFootprintsStage(circuitJson, this.ctx, {
        includeBuiltin3dModels: options?.includeBuiltin3dModels,
        rewriteUserModelPaths: options?.rewriteUserModelPaths,
      }),
      new AddTracesStage(circuitJson, this.ctx),
      new AddViasStage(circuitJson, this.ctx),
      new AddCopperPoursStage(circuitJson, this.ctx),
      new AddKeepoutsStage(circuitJson, this.ctx),
      new AddStandalonePcbElements(circuitJson, this.ctx),
      new AddGraphicsStage(circuitJson, this.ctx),
    ]
  }

  step() {
    if (!this.currentStage) {
      this.finished = true
      return
    }
    this.currentStage.step()
    if (this.currentStage.finished) {
      this.currentStageIndex++
    }
  }

  runUntilFinished() {
    while (!this.finished) {
      this.step()
    }
  }

  getOutput(): KicadPcb {
    return this.ctx.kicadPcb!
  }

  /**
   * Get the output as a string
   */
  getOutputString(): string {
    return this.ctx.kicadPcb!.getString()
  }

  /**
   * Returns CDN URLs for 3D model files needed by builtin footprints in this PCB.
   * The CLI can use these to download and include the models in the project zip.
   */
  getModel3dSourcePaths(): string[] {
    return this.ctx.pcbModel3dSourcePaths ?? []
  }
}
