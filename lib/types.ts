import type { CircuitJsonUtilObjects } from "@tscircuit/circuit-json-util"
import type { CircuitJson, SchematicComponent } from "circuit-json"
import type { KicadSch, KicadPcb, SchematicSymbol } from "kicadts"
import type { Matrix } from "transformation-matrix"
import type { PaperDimensions } from "./schematic/selectSchematicPaperSize"
import type { SchematicConnectionGrid } from "./schematic/stages/utils/schematicCoordinates"

// Type aliases for IDs to make context clearer
export type SchematicPortId = string
export type SchematicTraceId = string
export type PcbPortId = string
export type PcbTraceId = string

export interface PcbNetInfo {
  id: number
  name: string
}

export interface SymbolEntry {
  symbolName: string
  symbol: SchematicSymbol
  /**
   * Whether this symbol is from a standard library footprint (has footprinter_string).
   * If true, this is a builtin/standard symbol. If false, it's a custom/inline symbol.
   */
  isBuiltin?: boolean
}

export interface FootprintEntry {
  footprintName: string
  kicadModString: string
  model3dSourcePaths: string[]
  /**
   * Whether this footprint is from a standard library footprint (has footprinter_string).
   * If true, this is a builtin/standard footprint. If false, it's a custom/inline footprint.
   */
  isBuiltin?: boolean
}

export interface KicadLibraryOutput {
  kicadSymString: string
  symbols: SymbolEntry[]
  footprints: FootprintEntry[]
  fpLibTableString: string
  symLibTableString: string
  model3dSourcePaths: string[]
}

export interface ConverterContext {
  db: CircuitJsonUtilObjects
  circuitJson: CircuitJson
  kicadSch?: KicadSch
  kicadPcb?: KicadPcb

  /** Scale factor used to convert circuit-json schematic units into KiCad mm */
  kicadSchematicScaleFactor?: number

  /** Default KiCad pin length (mm) for custom and non-chip library symbols */
  customSymbolPinLength?: number

  /** Circuit JSON to KiCad schematic transformation matrix */
  c2kMatSch?: Matrix

  /** Shared grid placement for pins and every attached schematic connection. */
  schematicConnectionGrid?: SchematicConnectionGrid
  schematicComponentPositions?: Map<
    SchematicComponent["schematic_component_id"],
    { x: number; y: number }
  >

  /** Circuit JSON to KiCad PCB transformation matrix */
  c2kMatPcb?: Matrix

  /** Selected paper size for schematic */
  schematicPaperSize?: PaperDimensions

  // Hierarchical schematic sheet data (set per-file when a design has sheets)
  /**
   * UUID written as this file's own top-level `(uuid ...)`. When set,
   * InitializeSchematicStage uses it instead of generating a random one so the
   * root uuid can be shared across the root file, child files, sheet nodes and
   * the `.kicad_pro`.
   */
  schematicFileUuid?: string
  /**
   * Prefix used for every symbol `(instances ... (path ...))` in this file.
   * Root/legacy files use `/<rootUuid>`; child sheet files use
   * `/<rootUuid>/<sheetNodeUuid>` (KiCad requires the root uuid first).
   */
  symbolInstancePathPrefix?: string

  /**
   * Lib id for each schematic component whose pin numbering differs from an
   * earlier instance of the same library symbol, keyed by
   * schematic_component_id. Set by AddLibrarySymbolsStage.
   */
  schematicComponentLibraryIds?: Map<string, string>

  // Optional data that can be shared between stages
  pinPositions?: Map<SchematicPortId, { x: number; y: number }>
  wireConnections?: Map<SchematicTraceId, SchematicPortId[]>

  // PCB-specific data
  pcbPadPositions?: Map<PcbPortId, { x: number; y: number }>
  pcbNetMap?: Map<string, PcbNetInfo> // Connectivity key or Circuit JSON element ID to KiCad net metadata
  numLayers?: number // Number of copper layers (2, 4, 6, 8)
  edgeCutsWidth?: number // Generated Edge.Cuts stroke width in millimetres

  // PCB 3D model options
  /** Project name used as the .3dshapes folder for user-provided 3D models */
  projectName?: string
  /** CDN URLs of 3D models needed for this PCB (collected during footprint stage) */
  pcbModel3dSourcePaths?: string[]

  // Library-specific data
  libraryName?: string
  fpLibraryName?: string
  kicadSchString?: string
  kicadPcbString?: string
  symbolEntries?: SymbolEntry[]
  footprintEntries?: FootprintEntry[]
  libraryOutput?: KicadLibraryOutput
}

export abstract class ConverterStage<Input, Output> {
  MAX_ITERATIONS = 1000
  iteration = 0

  finished = false

  input: Input
  ctx: ConverterContext

  constructor(input: Input, ctx: ConverterContext) {
    this.input = input
    this.ctx = ctx
  }

  step(): void {
    this.iteration++
    if (this.iteration > this.MAX_ITERATIONS) {
      throw new Error("Max iterations reached")
    }
    this._step()
  }

  _step(): void {
    throw new Error("Not implemented")
  }

  runUntilFinished(): void {
    while (!this.finished) {
      this.step()
    }
  }

  getOutput(): Output {
    throw new Error("Not implemented")
  }
}
