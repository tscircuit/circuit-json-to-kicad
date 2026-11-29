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

function renderPanel(ids: number[], expected: boolean) {
  const points = [
    [260, 80],
    [260, 154],
    [450, 80],
    [450, 154],
    [640, 80],
    [640, 154],
  ] as const
  const pairs = [
    [0, 2],
    [2, 4],
    [1, 5],
  ] as const
  const linked = (a: number, b: number) =>
    Boolean(ids[a] && ids[a] === ids[b])
  const count = pairs.filter(([a, b]) => linked(a, b)).length
  const title = expected ? "SOURCE INTENT (EXPECTED)" : "KICAD EXPORT"
  const status = `${count} / 3 expected links preserved`
  const lines = [
    `<g transform="translate(0 ${expected ? 64 : 300})">`,
    '  <rect x="12" y="0" width="736" height="220" rx="8" fill="#102b24" stroke="#49665e"/>',
    `  <text x="30" y="25" fill="#ffffff" font-size="16" font-weight="bold">${title}</text>`,
    `  <text x="730" y="25" text-anchor="end" fill="${count === 3 ? "#78e6a0" : "#ff8989"}" font-size="15" font-weight="bold">${status}</text>`,
    '  <text x="30" y="77" fill="#54e1f5" font-size="15" font-weight="bold">UNKEYED SIGNAL</text>',
    '  <text x="30" y="97" fill="#d2e4df" font-size="12">R1.1 - R2.1 - R3.1</text>',
    '  <text x="30" y="151" fill="#ffd16a" font-size="15" font-weight="bold">KEYED CONTROL</text>',
    '  <text x="30" y="171" fill="#d2e4df" font-size="12">R1.2 - R3.2</text>',
  ]
  const previousByNet = new Map<number, number>()
  for (const [i, id] of ids.entries()) {
    if (!id) continue
    const previous = previousByNet.get(id)
    if (previous !== undefined) {
      const [x1, y1] = points[previous]!
      const [x2, y2] = points[i]!
      const color = id === ids[1] ? "#ffd16a" : "#54e1f5"
      const path =
        previous === 1 && i === 5
          ? `M ${x1} ${y1} V 199 H ${x2} V ${y2}`
          : `M ${x1} ${y1} L ${x2} ${y2}`
      lines.push(
        `  <path d="${path}" fill="none" stroke="${color}" stroke-width="3" stroke-dasharray="8 5" stroke-linejoin="round"/>`,
      )
    }
    previousByNet.set(id, i)
  }
  for (const [a, b] of pairs) {
    if (linked(a, b)) continue
    const [x1, y1] = points[a]
    const [x2, y2] = points[b]
    const x = (x1 + x2) / 2
    const y = a === 1 ? 199 : (y1 + y2) / 2
    lines.push(
      `  <path d="M ${x - 7} ${y - 7} l 14 14 M ${x + 7} ${y - 7} l -14 14" stroke="#ff7777" stroke-width="3" stroke-linecap="round"/>`,
      `  <text x="${x}" y="${y - 13}" text-anchor="middle" fill="#ff8989" font-size="12" font-weight="bold">MISSING</text>`,
    )
  }
  for (const [i, [x, y]] of points.entries()) {
    const id = ids[i] ?? 0
    const unused = i === 3 && id === 0
    const color = unused
      ? "#667b75"
      : id === 0
        ? "#ff7777"
        : id === ids[1]
          ? "#ffd16a"
          : "#54e1f5"
    const label = unused
      ? "unused"
      : id === 0
        ? "no net"
        : expected
          ? i % 2 === 0
            ? "signal"
            : "control"
          : `net ${id}`
    lines.push(
      `  <text x="${x}" y="${y - 22}" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="bold">R${Math.floor(i / 2) + 1}.${(i % 2) + 1}</text>`,
      `  <rect x="${x - 35}" y="${y - 15}" width="70" height="30" rx="4" fill="#18382f" stroke="${color}" stroke-width="2"/>`,
      `  <text x="${x}" y="${y + 4}" text-anchor="middle" fill="${color}" font-size="12" font-weight="bold">${label}</text>`,
    )
  }
  lines.push("</g>")
  return lines
}

function renderSnapshot(ids: number[]) {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="760" height="560" viewBox="0 0 760 560" font-family="Arial, sans-serif">',
    '  <rect width="760" height="560" fill="#091b16"/>',
    '  <text x="20" y="27" fill="#ffffff" font-size="21" font-weight="bold">Issue #31 - Unrouted source trace connectivity</text>',
    '  <text x="20" y="47" fill="#d2e4df" font-size="13">Dashed lines = shared net (ratsnest), not routed copper. Red X = missing expected link.</text>',
    ...renderPanel([1, 2, 1, 0, 1, 2], true),
    ...renderPanel(ids, false),
    '  <text x="20" y="543" fill="#d2e4df" font-size="12">Connectivity diagram from serialized KiCad pad net IDs; not a native KiCad screenshot.</text>',
    "</svg>",
    "",
  ].join("\n")
}

test("visual snapshot of exported unrouted pad connectivity", () => {
  const pcb = exportPcb()
  expect(pcb.segments).toHaveLength(0)
  const svg = renderSnapshot(getPadNetIds(pcb))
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
