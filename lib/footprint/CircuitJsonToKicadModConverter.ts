import { cju } from "@tscircuit/circuit-json-util"
import type { CircuitJson } from "circuit-json"
import { parseKicadMod } from "kicadts"
import { CircuitJsonToKicadLibraryConverter } from "../kicad-library/CircuitJsonToKicadLibraryConverter"
import type { FootprintEntry } from "../types"
import { normalizeCircuitJsonForKicadMod } from "./normalizeCircuitJsonForKicadMod"

export interface CircuitJsonToKicadModOptions {
  libraryName?: string
  footprintLibraryName?: string
  footprintName?: string
}

export class CircuitJsonToKicadModConverter {
  private readonly libraryConverter: CircuitJsonToKicadLibraryConverter
  private readonly footprintName?: string
  private readonly isSingleComponentInput: boolean

  constructor(
    circuitJson: CircuitJson,
    options: CircuitJsonToKicadModOptions = {},
  ) {
    this.footprintName = options.footprintName
    const elements = Array.isArray(circuitJson) ? circuitJson : []
    this.isSingleComponentInput = cju(elements).pcb_component.list().length <= 1
    const normalizedCircuitJson = normalizeCircuitJsonForKicadMod({
      circuitJson,
      footprintName: options.footprintName,
    })
    this.libraryConverter = new CircuitJsonToKicadLibraryConverter(
      normalizedCircuitJson,
      {
        libraryName: options.libraryName,
        footprintLibraryName: options.footprintLibraryName,
      },
    )
  }

  get finished(): boolean {
    return this.libraryConverter.finished
  }

  get currentStage() {
    return this.libraryConverter.currentStage
  }

  step(): void {
    this.libraryConverter.step()
  }

  runUntilFinished(): void {
    this.libraryConverter.runUntilFinished()
  }

  getOutput(): FootprintEntry {
    const footprints = this.libraryConverter.getFootprints()

    if (footprints.length === 0) {
      throw new Error("No footprints were generated from Circuit JSON.")
    }

    if (this.footprintName) {
      const bareRequestedName =
        this.footprintName.split(":").pop()?.trim() || this.footprintName
      const matchingFootprint = footprints.find(
        (footprint) =>
          footprint.footprintName === this.footprintName ||
          footprint.footprintName === bareRequestedName,
      )

      if (matchingFootprint) {
        return matchingFootprint
      }

      if (this.isSingleComponentInput && footprints.length === 1) {
        const singleFootprint = footprints[0]!
        const parsedFootprint = parseKicadMod(singleFootprint.kicadModString)
        parsedFootprint.libraryLink = bareRequestedName
        return {
          ...singleFootprint,
          footprintName: bareRequestedName,
          kicadModString: parsedFootprint.getString(),
        }
      }

      throw new Error(
        `Footprint "${this.footprintName}" not found. Available footprints: ${footprints
          .map((footprint) => footprint.footprintName)
          .join(", ")}`,
      )
    }

    if (footprints.length === 1) {
      return footprints[0]!
    }

    const customFootprints = footprints.filter(
      (footprint) => !footprint.isBuiltin,
    )
    if (customFootprints.length === 1) {
      return customFootprints[0]!
    }

    throw new Error(
      `Multiple footprints were generated. Pass footprintName to CircuitJsonToKicadModConverter. Available footprints: ${footprints
        .map((footprint) => footprint.footprintName)
        .join(", ")}`,
    )
  }

  getOutputString(): string {
    return this.getOutput().kicadModString
  }

  getModel3dSourcePaths(): string[] {
    return this.getOutput().model3dSourcePaths
  }
}
