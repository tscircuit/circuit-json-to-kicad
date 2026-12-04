import { expect, test } from "bun:test"
import { parseKicadSch } from "kicadts"
import { exportNativeSchematicNets } from "../../fixtures/export-native-schematic-nets"
import { runGeneratedSystemRepro } from "../../fixtures/run-generated-system-repro"

test("repro25: convert the blood pressure monitor multisheet generated system", async () => {
  const fixtureUrl = new URL(
    "../../assets/repro25-generated-system-blood-pressure-monitor.circuit.json",
    import.meta.url,
  )
  const nets = await exportNativeSchematicNets(
    await Bun.file(fixtureUrl).json(),
  )
  expect(nets).toContainEqual({
    name: "VREF_2_5",
    pins: ["C2.1", "C3.1", "R3.2", "R4.1", "U3.1", "U3.2"],
  })
  expect(nets).toContainEqual({
    name: "Net-(R4-Pad2)",
    pins: ["R4.2", "R6.1", "U2A.1"],
  })
  expect(nets).toContainEqual({
    // The coalesced island now inherits its source-backed inline net name.
    name: "/Pressure Sensor + ADC Filter/IBIAS_SET",
    pins: ["R18.2", "R21.1", "U2D.1"],
  })
  await runGeneratedSystemRepro({
    fixtureUrl,
    rootFilename: "blood_pressure_monitor.kicad_sch",
    snapshotPath: import.meta.path,
    debugOutputName:
      "repro25-generated-system-blood-pressure-monitor.stacked.png",
    sheetComparisonLayout: "vertical",
    expectedSheetNames: [
      "Input + Reference",
      "Connectors + Jumpers + Test Points",
      "Programming",
      "INA + Filter",
      "MCU",
      "Pressure Sensor + ADC Filter",
      "Motor Driver",
    ],
    assertKicadSchematicFiles: (files) => {
      const connectorsSheet = files.find(
        ({ filename }) => filename === "interfaces.kicad_sch",
      )
      expect(connectorsSheet).toBeDefined()

      const groundSymbols = parseKicadSch(
        connectorsSheet!.content,
      ).symbols.filter(
        (symbol: any) => symbol._sxLibId?.value === "Custom:rail_down",
      )
      // One GND symbol belongs to J3 and one to TP7. The unassigned root-page
      // label must not be copied into this child sheet as a second TP7 symbol.
      expect(groundSymbols).toHaveLength(2)
    },
  })
}, 120_000)
