import { expect, test } from "bun:test"
import type { CircuitJson } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { KicadToCircuitJsonConverter } from "kicad-to-circuit-json"
import { parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"
import sharp from "sharp"
import { stackCircuitJsonKicadPngs } from "../../fixtures/stackCircuitJsonKicadPngs"

function createCircuitJson(): CircuitJson {
  const circuitJson: CircuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center: { x: 0, y: 0 },
      width: 14,
      height: 8,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
  ]

  for (const [index, x] of [-4, 0, 4].entries()) {
    const y = index === 1 ? 1 : 0
    const componentId = `source_component_${index}`
    const pcbComponentId = `pcb_component_${index}`
    circuitJson.push(
      {
        type: "source_component",
        source_component_id: componentId,
        name: `R${index + 1}`,
        ftype: "simple_resistor",
        resistance: 1000,
      },
      {
        type: "pcb_component",
        pcb_component_id: pcbComponentId,
        source_component_id: componentId,
        center: { x, y },
        width: 1,
        height: 2,
        layer: "top",
        rotation: 0,
        obstructs_within_bounds: false,
      },
    )
    for (const pin of [1, 2]) {
      const sourcePortId = `source_port_${index}_${pin}`
      const pcbPortId = `pcb_port_${index}_${pin}`
      const padY = y + (pin === 1 ? 0.7 : -0.7)
      circuitJson.push(
        {
          type: "source_port",
          source_port_id: sourcePortId,
          source_component_id: componentId,
          name: String(pin),
          pin_number: pin,
        },
        {
          type: "pcb_port",
          pcb_port_id: pcbPortId,
          pcb_component_id: pcbComponentId,
          source_port_id: sourcePortId,
          x,
          y: padY,
          layers: ["top"],
        },
        {
          type: "pcb_smtpad",
          pcb_smtpad_id: `pcb_smtpad_${index}_${pin}`,
          pcb_component_id: pcbComponentId,
          pcb_port_id: pcbPortId,
          shape: "rect",
          x,
          y: padY,
          width: 0.8,
          height: 0.9,
          layer: "top",
          port_hints: [String(pin)],
        },
      )
    }
  }

  circuitJson.push(
    {
      type: "source_trace",
      source_trace_id: "source_trace_ab",
      connected_source_port_ids: ["source_port_0_1", "source_port_1_1"],
      connected_source_net_ids: [],
    },
    {
      type: "source_trace",
      source_trace_id: "source_trace_bc",
      connected_source_port_ids: ["source_port_1_1", "source_port_2_1"],
      connected_source_net_ids: [],
    },
    {
      type: "source_trace",
      source_trace_id: "source_trace_control",
      connected_source_port_ids: ["source_port_0_2", "source_port_2_2"],
      connected_source_net_ids: [],
      subcircuit_connectivity_map_key: "control",
      display_name: "CONTROL",
    },
  )
  return circuitJson
}

function exportPcb(circuitJson = createCircuitJson()) {
  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  return parseKicadPcb(converter.getOutputString())
}

function getPadNetIds(pcb: ReturnType<typeof exportPcb>) {
  expect(pcb.footprints).toHaveLength(3)
  return pcb.footprints.flatMap((footprint) =>
    ["1", "2"].map((number) => {
      const pad = footprint.fpPads.find((p) => p.number === number)
      expect(pad).toBeDefined()
      return pad?.net?.id ?? 0
    }),
  )
}

test("unrouted source traces without keys preserve a shared net", () => {
  const pcb = exportPcb()
  const [a, controlA, b, unused, c, controlC] = getPadNetIds(pcb)
  expect(pcb.segments).toHaveLength(0)
  expect(pcb.nets.filter((net) => net.id !== 0)).toHaveLength(2)
  expect(a).toBeGreaterThan(0)
  expect(a).toBe(b)
  expect(b).toBe(c)
  expect(controlA).toBeGreaterThan(0)
  expect(controlA).toBe(controlC)
  expect(a).not.toBe(controlA)
  expect(unused).toBe(0)
})

test("render actual source and exported PCB with ratsnest", async () => {
  const circuitJson = createCircuitJson()
  const converter = new CircuitJsonToKicadPcbConverter(circuitJson)
  converter.runUntilFinished()
  const kicadFileContent = converter.getOutputString()
  const pcb = parseKicadPcb(kicadFileContent)
  expect(pcb.segments).toHaveLength(0)

  // KiCad's layer plot does not include airwires. Re-import the actual
  // serialized KiCad file and render its PCB with the standard ratsnest renderer.
  const importer = new KicadToCircuitJsonConverter()
  importer.addFile("repro31.kicad_pcb", kicadFileContent)
  importer.runUntilFinished()
  const exportedCircuitJson = importer.getOutput()

  const options = {
    shouldDrawRatsNest: true,
    includeVersion: false,
    width: 800,
    height: 400,
  }
  const sourceSvg = convertCircuitJsonToPcbSvg(circuitJson, options)
  const exportedSvg = convertCircuitJsonToPcbSvg(exportedCircuitJson, options)
  expect(sourceSvg).toContain("pcb_rats_nest")
  expect(exportedSvg).toContain("pcb_rats_nest")

  const sourcePng = await sharp(Buffer.from(sourceSvg)).png().toBuffer()
  const exportedPng = await sharp(Buffer.from(exportedSvg)).png().toBuffer()
  const comparison = await stackCircuitJsonKicadPngs(sourcePng, exportedPng)
  const snapshot = await sharp(comparison).png({ palette: true }).toBuffer()

  // Temporarily expose the generated snapshot bytes for the initial golden
  // fixture to be collected from the CI run. No source/credentials are logged.
  if (process.env.CI) {
    const encoded = snapshot.toString("base64")
    for (let i = 0; i < encoded.length; i += 2048) {
      console.log(`REPRO31_PNG:${i}:${encoded.slice(i, i + 2048)}`)
    }
    console.log(`REPRO31_PNG_LENGTH:${encoded.length}`)
  }
  await expect(snapshot).toMatchPngSnapshot(import.meta.path)
}, 60_000)


test("unkeyed traces reuse a connected keyed net", () => {
  const circuitJson = createCircuitJson()
  for (const element of circuitJson) {
    if (
      element.type === "source_trace" &&
      element.source_trace_id === "source_trace_bc"
    ) {
      element.subcircuit_connectivity_map_key = "signal"
      element.display_name = "SIGNAL"
    }
  }

  const pcb = exportPcb(circuitJson)
  const [a, controlA, b, unused, c, controlC] = getPadNetIds(pcb)
  expect(pcb.nets.filter((net) => net.id !== 0)).toHaveLength(2)
  expect(a).toBeGreaterThan(0)
  expect(a).toBe(b)
  expect(b).toBe(c)
  expect(pcb.nets.find((net) => net.id === a)?.name).toBe("SIGNAL")
  expect(controlA).toBe(controlC)
  expect(controlA).not.toBe(a)
  expect(unused).toBe(0)
})

test("routed copper reuses the inferred source trace net", () => {
  const circuitJson = createCircuitJson()
  circuitJson.push({
    type: "pcb_trace",
    pcb_trace_id: "pcb_trace_ab",
    source_trace_id: "source_trace_ab",
    route: [
      { route_type: "wire", x: -4, y: 0.7, width: 0.25, layer: "top" },
      { route_type: "wire", x: 0, y: 1.7, width: 0.25, layer: "top" },
    ],
  })
  const pcb = exportPcb(circuitJson)
  const [a, , b] = getPadNetIds(pcb)
  expect(a).toBeGreaterThan(0)
  expect(a).toBe(b)
  expect(pcb.segments).toHaveLength(1)
  expect(pcb.segments[0]?.net?.id).toBe(a)
})
