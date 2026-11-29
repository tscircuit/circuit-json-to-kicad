import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import type { CircuitJson } from "circuit-json"
import { parseKicadPcb } from "kicadts"
import { CircuitJsonToKicadPcbConverter } from "lib/pcb/CircuitJsonToKicadPcbConverter"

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
        center: { x, y: 0 },
        width: 2,
        height: 1,
        layer: "top",
        rotation: 0,
        obstructs_within_bounds: false,
      },
    )
    for (const pin of [1, 2]) {
      const sourcePortId = `source_port_${index}_${pin}`
      const pcbPortId = `pcb_port_${index}_${pin}`
      const padX = x + (pin === 1 ? -0.6 : 0.6)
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
          x: padX,
          y: 0,
          layers: ["top"],
        },
        {
          type: "pcb_smtpad",
          pcb_smtpad_id: `pcb_smtpad_${index}_${pin}`,
          pcb_component_id: pcbComponentId,
          pcb_port_id: pcbPortId,
          shape: "rect",
          x: padX,
          y: 0,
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

test("visual snapshot of exported unrouted pad connectivity", () => {
  const pcb = exportPcb()
  expect(pcb.segments).toHaveLength(0)
  const ids = getPadNetIds(pcb)
  // Render a connectivity diagram from the serialized KiCad pad net IDs,
  // not the input source traces. This is not a native KiCad screenshot.
  const points = [
    [60, 70],
    [100, 120],
    [180, 70],
    [220, 120],
    [300, 70],
    [340, 120],
  ] as const
  const lines: string[] = []
  const previousByNet = new Map<number, number>()
  for (const [i, id] of ids.entries()) {
    if (id === 0) continue
    const previous = previousByNet.get(id)
    if (previous !== undefined) {
      const [x1, y1] = points[previous]!
      const [x2, y2] = points[i]!
      lines.push(
        `  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-dasharray="5 4"/>`,
      )
    }
    previousByNet.set(id, i)
  }
  const pads = points.map(
    ([x, y], i) =>
      `  <rect x="${x - 12}" y="${y - 8}" width="24" height="16" rx="2" fill="#c83434"/><text x="${x}" y="${y + 22}" text-anchor="middle" fill="#fff" font-size="11">R${Math.floor(i / 2) + 1}.${(i % 2) + 1}</text>`,
  )
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="170" viewBox="0 0 400 170">',
    '  <rect width="400" height="170" fill="#102c24"/>',
    '  <text x="200" y="24" text-anchor="middle" fill="#fff" font-size="14">Exported unrouted pad connectivity</text>',
    ...lines,
    ...pads,
    "</svg>",
    "",
  ].join("\n")
  expect(svg).toBe(
    readFileSync(
      new URL(
        "./__snapshots__/repro31-ratsnest-source-traces.snap.svg",
        import.meta.url,
      ),
      "utf8",
    ),
  )
})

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
      { route_type: "wire", x: -4.6, y: 0, width: 0.25, layer: "top" },
      { route_type: "wire", x: -0.6, y: 0, width: 0.25, layer: "top" },
    ],
  })
  const pcb = exportPcb(circuitJson)
  const [a, , b] = getPadNetIds(pcb)
  expect(a).toBeGreaterThan(0)
  expect(a).toBe(b)
  expect(pcb.segments).toHaveLength(1)
  expect(pcb.segments[0]?.net?.id).toBe(a)
})
